import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ExpandedWidgetGrid } from "../components/ExpandedWidgetGrid";
import { NotificationsCard } from "../components/NotificationsCard";
import { OnboardingPanel } from "../components/OnboardingPanel";
import { bootstrapEnginePlugins, useEngineStore } from "../engine/engineStore";
import { createInitialMachineState, DEFAULT_ENGINE_CONFIG } from "../engine/stateMachine";
import { mockDriver } from "../providers/mockDriver";
import { registerLiveProviderPlugins } from "../providers/providerEngineBridge";
import { useProviderStore } from "../providers/providerStore";
import {
  computeBackoffMs,
  refreshProviderSnapshot,
  setCustomProviderTransport,
  useProvider,
  type ProviderTransport,
} from "../providers/useProvider";
import type { ProviderEnvelope, ProviderName } from "../types/generated";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function HarnessMedia() {
  const { state, unavailable, connectionStatus, retryCount } = useProvider("media");
  return (
    <div>
      <span data-testid="conn">{connectionStatus}</span>
      <span data-testid="retries">{retryCount}</span>
      <span data-testid="kind">{state.kind}</span>
      {unavailable ? (
        <span data-testid="unavail">{`${unavailable.reason} | ${unavailable.fix_hint}`}</span>
      ) : null}
    </div>
  );
}

describe("Provider hooks, backoff, Unavailable handling & OS gating", () => {
  let container: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    mockDriver.reset();
    useProviderStore.getState().resetStore();
    useEngineStore.setState({
      machine: createInitialMachineState(),
      engineConfig: DEFAULT_ENGINE_CONFIG,
      visible: true,
      settingsOpen: false,
    });
    bootstrapEnginePlugins();
    registerLiveProviderPlugins();
    setCustomProviderTransport(null);
  });

  afterEach(async () => {
    vi.useRealTimers();
    setCustomProviderTransport(null);
    await act(async () => {
      root.unmount();
    });
    container.remove();
  });

  it("computes capped exponential backoff delays starting at 500ms", () => {
    expect(computeBackoffMs(0)).toBe(500);
    expect(computeBackoffMs(1)).toBe(1000);
    expect(computeBackoffMs(2)).toBe(2000);
    expect(computeBackoffMs(10)).toBe(30_000);
  });

  it("surfaces typed Unavailable and recovers automatically with exponential backoff", async () => {
    vi.useFakeTimers();
    let calls = 0;

    const flakyTransport: ProviderTransport = {
      subscribe: async () => () => {},
      getSnapshot: async (provider: ProviderName): Promise<ProviderEnvelope> => {
        calls += 1;
        if (calls <= 2) {
          throw new Error("IPC bridge disconnected");
        }
        return mockDriver.getSnapshot(provider);
      },
      setProviderEnabled: async (p, e) => mockDriver.setProviderEnabled(p, e),
      mediaControl: async (c) => mockDriver.mediaControl(c),
      getPermissions: async () => mockDriver.getPermissions(),
      requestPermission: async (k) => mockDriver.requestPermission(k),
      openPermissionSettings: async () => {},
      getOnboardingCompleted: async () => mockDriver.getOnboardingCompleted(),
      setOnboardingCompleted: async (c) => mockDriver.setOnboardingCompleted(c),
      getCalendarIcsUrls: async () => mockDriver.getCalendarIcsUrls(),
      addCalendarIcsUrl: async (u) => mockDriver.addCalendarIcsUrl(u),
      removeCalendarIcsUrl: async (u) => mockDriver.removeCalendarIcsUrl(u),
      setMode: async () => {},
      dispatchMockAction: async () => {},
    };

    setCustomProviderTransport(flakyTransport);

    await act(async () => {
      root.render(<HarnessMedia />);
    });
    await act(async () => {
      await Promise.resolve();
    });

    expect(container.querySelector('[data-testid="kind"]')?.textContent).toBe("unavailable");
    expect(container.querySelector('[data-testid="conn"]')?.textContent).toBe("reconnecting");
    expect(container.querySelector('[data-testid="unavail"]')?.textContent).toContain(
      "IPC bridge disconnected",
    );

    // First retry at 500ms still fails -> schedules second retry at 1000ms
    await act(async () => {
      await vi.advanceTimersByTimeAsync(500);
    });
    expect(calls).toBe(2);
    expect(container.querySelector('[data-testid="retries"]')?.textContent).toBe("2");

    // Second retry after 1000ms succeeds and transitions to ready/connected
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(calls).toBe(3);
    expect(container.querySelector('[data-testid="kind"]')?.textContent).toBe("ready");
    expect(container.querySelector('[data-testid="conn"]')?.textContent).toBe("connected");
    expect(container.querySelector('[data-testid="retries"]')?.textContent).toBe("0");
  });

  it("hides Notifications completely when Unsupported (macOS) and reveals them on Windows", async () => {
    mockDriver.setNotificationsSupported(false);

    await act(async () => {
      root.render(
        <div>
          <NotificationsCard />
          <ExpandedWidgetGrid />
        </div>,
      );
    });
    await act(async () => {
      await refreshProviderSnapshot("notifications");
    });

    expect(container.querySelector('[data-testid="notifications-widget-card"]')).toBeNull();
    expect(container.querySelector('[data-testid="notifications-widget-disabled"]')).toBeNull();
    expect(container.textContent).not.toContain("Notifications");

    // Simulate switching to Windows 11 with granted permission
    await act(async () => {
      mockDriver.setNotificationsSupported(true);
      mockDriver.setProviderEnabled("notifications", true);
      mockDriver.requestPermission("notifications");
      await Promise.resolve();
    });

    expect(container.querySelector('[data-testid="notifications-widget-card"]')).not.toBeNull();
    expect(container.textContent).toContain("Build Passed");
  });

  it("never grants OS permissions until user opts in from onboarding", async () => {
    await act(async () => {
      useProviderStore.getState().setPermissions(mockDriver.getPermissions());
      root.render(<OnboardingPanel />);
    });

    const calPerm = mockDriver.getPermissions().find((p) => p.kind === "calendar");
    expect(calPerm?.state).toBe("not_determined");
    expect(container.querySelector('[data-testid="onboarding-perm-calendar"]')).not.toBeNull();
    // Windows-only notifications permission is hidden on macOS
    expect(container.querySelector('[data-testid="onboarding-perm-notifications"]')).toBeNull();

    const calRow = container.querySelector('[data-testid="onboarding-perm-calendar"]');
    const grantBtn = Array.from(calRow?.querySelectorAll("button") ?? []).find(
      (b) => b.textContent === "Grant",
    );
    await act(async () => {
      grantBtn?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      await Promise.resolve();
    });

    const updated = mockDriver.getPermissions().find((p) => p.kind === "calendar");
    expect(updated?.state).toBe("granted");
  });
});
