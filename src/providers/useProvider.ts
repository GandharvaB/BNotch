import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { useCallback, useEffect } from "react";
import { isTauriRuntime } from "../lib/tauriBridge";
import type {
  MediaControlCommand,
  MockDriverAction,
  PermissionDescriptor,
  PermissionKind,
  PermissionState,
  ProviderEnvelope,
  ProviderMode,
  ProviderName,
  ProviderState,
} from "../types/generated";
import { mockDriver } from "./mockDriver";
import {
  useProviderStore,
  type ProviderConnectionStatus,
  type ProviderSnapshotMap,
} from "./providerStore";

export const PROVIDER_EVENT_CHANNEL = "bnotch://provider-event";
export const BASE_BACKOFF_MS = 500;
export const MAX_BACKOFF_MS = 30_000;

export function computeBackoffMs(attempt: number): number {
  return Math.min(BASE_BACKOFF_MS * Math.pow(2, Math.max(0, attempt)), MAX_BACKOFF_MS);
}

export interface ProviderTransport {
  subscribe: (onEnvelope: (env: ProviderEnvelope) => void) => Promise<() => void>;
  getSnapshot: (provider: ProviderName) => Promise<ProviderEnvelope>;
  setProviderEnabled: (provider: ProviderName, enabled: boolean) => Promise<ProviderEnvelope>;
  mediaControl: (command: MediaControlCommand) => Promise<void>;
  getPermissions: () => Promise<PermissionDescriptor[]>;
  requestPermission: (kind: PermissionKind) => Promise<PermissionState>;
  openPermissionSettings: (kind: PermissionKind) => Promise<void>;
  getOnboardingCompleted: () => Promise<boolean>;
  setOnboardingCompleted: (completed: boolean) => Promise<void>;
  getCalendarIcsUrls: () => Promise<string[]>;
  addCalendarIcsUrl: (url: string) => Promise<string[]>;
  removeCalendarIcsUrl: (url: string) => Promise<string[]>;
  setMode: (mode: ProviderMode) => Promise<void>;
  dispatchMockAction: (action: MockDriverAction) => Promise<void>;
}

const tauriTransport: ProviderTransport = {
  async subscribe(onEnvelope) {
    return listen<ProviderEnvelope>(PROVIDER_EVENT_CHANNEL, (event) => {
      onEnvelope(event.payload);
    });
  },
  getSnapshot: (provider) => invoke<ProviderEnvelope>("get_provider_snapshot", { provider }),
  setProviderEnabled: (provider, enabled) =>
    invoke<ProviderEnvelope>("set_provider_enabled", { provider, enabled }),
  mediaControl: (command) => invoke("media_control", { command }),
  getPermissions: () => invoke<PermissionDescriptor[]>("get_permissions"),
  requestPermission: (kind) => invoke<PermissionState>("request_permission", { kind }),
  openPermissionSettings: (kind) => invoke("open_permission_settings", { kind }),
  getOnboardingCompleted: () => invoke<boolean>("get_onboarding_completed"),
  setOnboardingCompleted: (completed) => invoke("set_onboarding_completed", { completed }),
  getCalendarIcsUrls: () => invoke<string[]>("get_calendar_ics_urls"),
  addCalendarIcsUrl: (url) => invoke<string[]>("add_calendar_ics_url", { url }),
  removeCalendarIcsUrl: (url) => invoke<string[]>("remove_calendar_ics_url", { url }),
  setMode: (mode) => invoke("set_provider_mode", { mode }),
  dispatchMockAction: (action) => invoke("mock_dispatch_action", { action }),
};

const browserMockTransport: ProviderTransport = {
  async subscribe(onEnvelope) {
    return mockDriver.subscribe(onEnvelope);
  },
  async getSnapshot(provider) {
    return mockDriver.getSnapshot(provider);
  },
  async setProviderEnabled(provider, enabled) {
    return mockDriver.setProviderEnabled(provider, enabled);
  },
  async mediaControl(command) {
    mockDriver.mediaControl(command);
  },
  async getPermissions() {
    return mockDriver.getPermissions();
  },
  async requestPermission(kind) {
    return mockDriver.requestPermission(kind);
  },
  async openPermissionSettings(kind) {
    mockDriver.requestPermission(kind);
  },
  async getOnboardingCompleted() {
    return mockDriver.getOnboardingCompleted();
  },
  async setOnboardingCompleted(completed) {
    mockDriver.setOnboardingCompleted(completed);
  },
  async getCalendarIcsUrls() {
    return mockDriver.getCalendarIcsUrls();
  },
  async addCalendarIcsUrl(url) {
    return mockDriver.addCalendarIcsUrl(url);
  },
  async removeCalendarIcsUrl(url) {
    return mockDriver.removeCalendarIcsUrl(url);
  },
  async setMode(mode) {
    useProviderStore.getState().setMode(mode);
  },
  async dispatchMockAction(action) {
    mockDriver.dispatchAction(action);
  },
};

let customTransport: ProviderTransport | null = null;

export function setCustomProviderTransport(transport: ProviderTransport | null): void {
  teardownSharedSubscription();
  clearAllRetryTimers();
  customTransport = transport;
}

export function getActiveTransport(): ProviderTransport {
  if (customTransport) return customTransport;
  return isTauriRuntime() ? tauriTransport : browserMockTransport;
}

let activeSubscribers = 0;
let sharedUnlisten: (() => void) | null = null;
let subscribeGeneration = 0;
const retryTimers = new Map<ProviderName, ReturnType<typeof setTimeout>>();

function clearRetryTimer(provider: ProviderName): void {
  const existing = retryTimers.get(provider);
  if (existing !== undefined) {
    clearTimeout(existing);
    retryTimers.delete(provider);
  }
}

function clearAllRetryTimers(): void {
  for (const timer of retryTimers.values()) {
    clearTimeout(timer);
  }
  retryTimers.clear();
}

export function acquireProviderStream(): () => void {
  activeSubscribers += 1;
  ensureSharedSubscription();
  let released = false;
  return () => {
    if (released) return;
    released = true;
    activeSubscribers = Math.max(0, activeSubscribers - 1);
    if (activeSubscribers === 0) {
      teardownSharedSubscription();
    }
  };
}

function ensureSharedSubscription(): void {
  if (sharedUnlisten) return;
  const gen = ++subscribeGeneration;
  const transport = getActiveTransport();
  void transport
    .subscribe((envelope) => {
      clearRetryTimer(envelope.event.provider);
      useProviderStore.getState().applyEnvelope(envelope);
    })
    .then((unlisten) => {
      if (gen !== subscribeGeneration || activeSubscribers <= 0) {
        unlisten();
        return;
      }
      sharedUnlisten = unlisten;
    })
    .catch((err: unknown) => {
      useProviderStore
        .getState()
        .setLastError(err instanceof Error ? err.message : "Provider event stream failed");
    });
}

function teardownSharedSubscription(): void {
  subscribeGeneration++;
  if (sharedUnlisten) {
    sharedUnlisten();
    sharedUnlisten = null;
  }
}

export async function refreshProviderSnapshot(provider: ProviderName, attempt = 0): Promise<void> {
  clearRetryTimer(provider);
  const transport = getActiveTransport();
  try {
    const envelope = await transport.getSnapshot(provider);
    useProviderStore.getState().applyEnvelope(envelope);
  } catch (err: unknown) {
    const reason = err instanceof Error ? err.message : String(err);
    const nextAttempt = attempt + 1;
    const delayMs = computeBackoffMs(attempt);
    const store = useProviderStore.getState();
    store.setConnectionState(provider, "reconnecting", nextAttempt);
    store.setUnavailableTransport(
      provider,
      `Provider "${provider}" connection failed: ${reason}`,
      `Reconnecting automatically in ${(delayMs / 1000).toFixed(1)} s.`,
    );
    const timer = setTimeout(() => {
      retryTimers.delete(provider);
      void refreshProviderSnapshot(provider, nextAttempt);
    }, delayMs);
    retryTimers.set(provider, timer);
  }
}

export async function setProviderEnabled(provider: ProviderName, enabled: boolean): Promise<void> {
  const transport = getActiveTransport();
  try {
    const envelope = await transport.setProviderEnabled(provider, enabled);
    useProviderStore.getState().applyEnvelope(envelope);
    await refreshPermissions();
  } catch (err: unknown) {
    const reason = err instanceof Error ? err.message : String(err);
    useProviderStore
      .getState()
      .setUnavailableTransport(
        provider,
        `Failed to ${enabled ? "enable" : "disable"} ${provider}: ${reason}`,
        "Check OS permissions or retry from Configure.",
      );
  }
}

export async function sendMediaControl(command: MediaControlCommand): Promise<void> {
  try {
    await getActiveTransport().mediaControl(command);
  } catch (err: unknown) {
    useProviderStore
      .getState()
      .setLastError(err instanceof Error ? err.message : "Media control failed");
  }
}

export async function refreshPermissions(): Promise<PermissionDescriptor[]> {
  try {
    const list = await getActiveTransport().getPermissions();
    useProviderStore.getState().setPermissions(list);
    return list;
  } catch {
    return useProviderStore.getState().permissions;
  }
}

export async function requestProviderPermission(kind: PermissionKind): Promise<PermissionState> {
  const result = await getActiveTransport().requestPermission(kind);
  await refreshPermissions();
  if (kind === "calendar") {
    await refreshProviderSnapshot("calendar");
  } else if (kind === "notifications") {
    await refreshProviderSnapshot("notifications");
  } else if (kind === "accessibility") {
    await refreshProviderSnapshot("hud");
  }
  return result;
}

export async function openProviderPermissionSettings(kind: PermissionKind): Promise<void> {
  await getActiveTransport().openPermissionSettings(kind);
  await refreshPermissions();
}

export async function loadInitialProviderMetadata(): Promise<void> {
  const transport = getActiveTransport();
  try {
    const [perms, onboardingCompleted, icsUrls] = await Promise.all([
      transport.getPermissions(),
      transport.getOnboardingCompleted(),
      transport.getCalendarIcsUrls(),
    ]);
    const store = useProviderStore.getState();
    store.setPermissions(perms);
    store.setOnboardingCompleted(onboardingCompleted);
    store.setIcsUrls(icsUrls);
  } catch (err: unknown) {
    useProviderStore
      .getState()
      .setLastError(err instanceof Error ? err.message : "Failed to initialize provider metadata");
  }
}

export async function completeProviderOnboarding(completed: boolean): Promise<void> {
  await getActiveTransport().setOnboardingCompleted(completed);
  useProviderStore.getState().setOnboardingCompleted(completed);
}

export async function addCalendarIcsSubscription(url: string): Promise<string[]> {
  const urls = await getActiveTransport().addCalendarIcsUrl(url);
  useProviderStore.getState().setIcsUrls(urls);
  await refreshProviderSnapshot("calendar");
  return urls;
}

export async function removeCalendarIcsSubscription(url: string): Promise<string[]> {
  const urls = await getActiveTransport().removeCalendarIcsUrl(url);
  useProviderStore.getState().setIcsUrls(urls);
  await refreshProviderSnapshot("calendar");
  return urls;
}

export async function setBackendProviderMode(mode: ProviderMode): Promise<void> {
  await getActiveTransport().setMode(mode);
  useProviderStore.getState().setMode(mode);
  const all: ProviderName[] = ["media", "calendar", "power", "notifications", "system", "hud"];
  await Promise.all(all.map((p) => refreshProviderSnapshot(p)));
}

export async function dispatchMockAction(action: MockDriverAction): Promise<void> {
  await getActiveTransport().dispatchMockAction(action);
  if (action.command === "calendarTriggerSoon") {
    await refreshProviderSnapshot("calendar");
  } else if (action.command.startsWith("media")) {
    await refreshProviderSnapshot("media");
  }
}

export interface UseProviderResult<K extends ProviderName> {
  state: ProviderState<ProviderSnapshotMap[K]>;
  data: ProviderSnapshotMap[K] | null;
  unavailable: {
    reason: string;
    fix_hint: string;
    permission: PermissionKind | null;
  } | null;
  isDisabled: boolean;
  isUnsupported: boolean;
  connectionStatus: ProviderConnectionStatus;
  retryCount: number;
  refresh: () => Promise<void>;
  setEnabled: (enabled: boolean) => Promise<void>;
  requestPermission: (kind: PermissionKind) => Promise<PermissionState>;
  openSettings: (kind: PermissionKind) => Promise<void>;
}

export function useProvider<K extends ProviderName>(name: K): UseProviderResult<K> {
  const state = useProviderStore((s) => s.states[name] as ProviderState<ProviderSnapshotMap[K]>);
  const connectionStatus = useProviderStore((s) => s.connectionStatus[name]);
  const retryCount = useProviderStore((s) => s.retryCount[name]);

  useEffect(() => {
    activeSubscribers += 1;
    ensureSharedSubscription();
    void refreshProviderSnapshot(name);

    return () => {
      activeSubscribers = Math.max(0, activeSubscribers - 1);
      clearRetryTimer(name);
      if (activeSubscribers === 0) {
        teardownSharedSubscription();
      }
    };
  }, [name]);

  const refresh = useCallback(() => refreshProviderSnapshot(name), [name]);
  const setEnabled = useCallback((enabled: boolean) => setProviderEnabled(name, enabled), [name]);

  const data = state.kind === "ready" ? state.data : null;
  const unavailable =
    state.kind === "unavailable"
      ? {
          reason: state.reason,
          fix_hint: state.fix_hint,
          permission: state.permission,
        }
      : null;

  return {
    state,
    data,
    unavailable,
    isDisabled: state.kind === "disabled",
    isUnsupported: state.kind === "unsupported",
    connectionStatus,
    retryCount,
    refresh,
    setEnabled,
    requestPermission: requestProviderPermission,
    openSettings: openProviderPermissionSettings,
  };
}
