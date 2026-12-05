import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { App } from "../App";
import { useEngineStore } from "../engine/engineStore";
import { createInitialMachineState, DEFAULT_ENGINE_CONFIG } from "../engine/stateMachine";
import { useGlassStore } from "../glass/glassStore";
import { DARK_GLASS_TOKENS } from "../glass/tokens";
import { FALLBACK_GLASS_CAPABILITIES, FALLBACK_LAYOUT } from "../lib/tauriBridge";
import { mockDriver } from "../providers/mockDriver";
import { useProviderStore } from "../providers/providerStore";
import { dispatchMockAction, setCustomProviderTransport } from "../providers/useProvider";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("Mock-driven Engine Integration", () => {
  let container: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    mockDriver.reset({ onboardingCompleted: true });
    useProviderStore.getState().resetStore();
    useEngineStore.setState({
      machine: createInitialMachineState(),
      engineConfig: DEFAULT_ENGINE_CONFIG,
      visible: true,
      displayMode: "primary",
      layout: FALLBACK_LAYOUT,
      hitRect: null,
      settingsOpen: false,
    });
    useGlassStore.setState({
      tokens: DARK_GLASS_TOKENS,
      capabilities: FALLBACK_GLASS_CAPABILITIES,
      a11yOverrides: { reduceTransparency: null, increaseContrast: null, reduceMotion: null },
    });
    setCustomProviderTransport(null);
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
  });

  it("drives compact <-> idle on media play/pause and switches tracks + artwork palette", async () => {
    await act(async () => {
      root.render(<App />);
      await Promise.resolve();
    });

    const pill = container.querySelector('[data-testid="bnotch-pill"]');
    expect(pill?.getAttribute("data-state")).toBe("idle");

    // 1. Play -> transitions idle -> compact("live-media")
    await act(async () => {
      await dispatchMockAction({ command: "mediaTogglePlay" });
    });

    expect(useEngineStore.getState().machine.view).toEqual({
      kind: "compact",
      activityId: "live-media",
    });
    expect(pill?.getAttribute("data-state")).toBe("compact");
    expect(container.textContent).toContain("Glass Horizon");

    // 2. Track change via next -> updates track & artwork palette
    await act(async () => {
      await dispatchMockAction({ command: "mediaNextTrack" });
    });
    expect(container.textContent).toContain("Midnight Notch");

    // Open expanded view to inspect artwork & CSS dominant/accent variables
    await act(async () => {
      pill?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    expect(pill?.getAttribute("data-state")).toBe("expanded");

    const mediaCard = container.querySelector('[data-testid="media-widget-card"]') as HTMLElement;
    expect(mediaCard).not.toBeNull();
    expect(mediaCard.style.getPropertyValue("--media-dominant")).toBe("#4c1d95");
    expect(mediaCard.style.getPropertyValue("--media-accent")).toBe("#f472b6");
    const artwork = container.querySelector(
      '[data-testid="media-artwork-img"]',
    ) as HTMLImageElement;
    expect(artwork?.src).toContain("data:image/svg+xml");

    // 3. Swipe left while expanded & playing -> advances to track 3 via engine bridge
    await act(async () => {
      useEngineStore.getState().dispatch({ type: "swipeLeft" });
      await Promise.resolve();
    });
    expect(container.textContent).toContain("Parallax Signal");

    // Collapse back to compact then pause -> returns to idle
    await act(async () => {
      useEngineStore.getState().dispatch({ type: "swipeUp" });
      await dispatchMockAction({ command: "mediaTogglePlay" });
    });
    expect(useEngineStore.getState().machine.view.kind).toBe("idle");
  });

  it("wakes into compact calendar alert on Event Starting Soon and reacts to Power AC plug-in", async () => {
    await act(async () => {
      root.render(<App />);
      await Promise.resolve();
    });

    // Event starting in 5 minutes overrides idle into compact("live-calendar")
    await act(async () => {
      await dispatchMockAction({
        command: "calendarTriggerSoon",
        title: "Release Standup",
        minutes_from_now: 5,
      });
    });

    expect(useEngineStore.getState().machine.view).toEqual({
      kind: "compact",
      activityId: "live-calendar",
    });
    expect(container.textContent).toContain("Soon");
    expect(container.textContent).toContain("Release Standup");

    // Plugging in AC power updates PowerBadge and shows charging state
    await act(async () => {
      await dispatchMockAction({
        command: "powerSetPlugged",
        on_ac_power: true,
        battery_percent: 88,
      });
    });

    await act(async () => {
      useEngineStore.getState().dispatch({ type: "click" });
    });
    const badge = container.querySelector('[data-testid="bnotch-power-badge"]');
    expect(badge?.textContent).toContain("Charging 88%");
  });
});
