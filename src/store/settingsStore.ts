import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import {
  disable as disableAutostart,
  enable as enableAutostart,
  isEnabled as isAutostartEnabled,
} from "@tauri-apps/plugin-autostart";
import { create } from "zustand";
import { useEngineStore } from "../engine/engineStore";
import { useGlassStore } from "../glass/glassStore";
import { isTauriRuntime } from "../lib/tauriBridge";
import type { DisplayMode } from "../types/island";
import {
  createDefaultSettingsV2,
  exportSettingsJson,
  migrateSettings,
  parseAndMigrateImportedJson,
  type BNotchSettingsV2,
} from "./settingsSchema";

const LOCAL_STORAGE_KEY = "bnotch:settings:v2";
const BROADCAST_CHANNEL = "bnotch:settings-sync";

let syncChannel: BroadcastChannel | null = null;
function getSyncChannel(): BroadcastChannel | null {
  if (typeof BroadcastChannel === "undefined") return null;
  if (!syncChannel) {
    syncChannel = new BroadcastChannel(BROADCAST_CHANNEL);
  }
  return syncChannel;
}

function applySettingsToRuntimeStores(settings: BNotchSettingsV2): void {
  const engine = useEngineStore.getState();
  engine.setDisplayMode(settings.general.display);
  engine.updateEngineConfig({
    inactivityTimeoutMs: settings.gestures.inactivityTimeoutMs,
    alwaysOpenOnHover: settings.gestures.alwaysOpenOnHover,
    autoReturnDismissed: settings.gestures.autoReturnDismissed,
    autoReturnDelayMs: settings.gestures.autoReturnDelayMs,
  });
  engine.updateGestureConfig({
    enabled: settings.gestures.enabled,
    invertVertical: settings.gestures.invertVertical,
    invertHorizontal: settings.gestures.invertHorizontal,
    verticalThresholdPx: settings.gestures.verticalThresholdPx,
    horizontalThresholdPx: settings.gestures.horizontalThresholdPx,
    cooldownMs: settings.gestures.cooldownMs,
  });

  useGlassStore.getState().updateTokens(settings.glass);
}

async function persistSettingsV2(next: BNotchSettingsV2, prev: BNotchSettingsV2): Promise<void> {
  if (!isTauriRuntime()) {
    if (typeof localStorage !== "undefined") {
      try {
        localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // Ignore quota error
      }
    }
    getSyncChannel()?.postMessage(next);
    return;
  }

  try {
    await invoke("save_v2_settings", { settingsBlob: next });
    if (next.general.launchAtLogin !== prev.general.launchAtLogin) {
      if (next.general.launchAtLogin) {
        await enableAutostart();
      } else {
        await disableAutostart();
      }
    }
    if (next.general.toggleShortcut !== prev.general.toggleShortcut) {
      await invoke("set_global_shortcut", { shortcut: next.general.toggleShortcut });
    }
    if (
      next.calendar.daysBehind !== prev.calendar.daysBehind ||
      next.calendar.daysAhead !== prev.calendar.daysAhead
    ) {
      await invoke("set_calendar_window_range", {
        daysBehind: next.calendar.daysBehind,
        daysAhead: next.calendar.daysAhead,
      });
    }
  } catch (err: unknown) {
    useSettingsStore
      .getState()
      .setSyncError(err instanceof Error ? err.message : "Failed saving settings");
  }
}

interface SettingsStoreState {
  settings: BNotchSettingsV2;
  hydrated: boolean;
  syncError: string | null;

  hydrateSettings: () => Promise<() => void>;
  updateSettings: (updater: (current: BNotchSettingsV2) => BNotchSettingsV2) => Promise<void>;
  setDisplayMode: (mode: DisplayMode) => Promise<void>;
  exportJson: () => string;
  importJson: (jsonText: string) => Promise<{ ok: true } | { ok: false; error: string }>;
  resetAll: () => Promise<void>;
  setSyncError: (error: string | null) => void;
}

export const useSettingsStore = create<SettingsStoreState>((set, get) => ({
  settings: createDefaultSettingsV2(),
  hydrated: false,
  syncError: null,

  setSyncError: (syncError) => set({ syncError }),

  hydrateSettings: async () => {
    let loadedRaw: unknown = null;
    if (isTauriRuntime()) {
      try {
        loadedRaw = await invoke<unknown>("get_v2_settings");
        if (!loadedRaw) {
          const [legacyDisplay, launch, shortcut] = await Promise.all([
            invoke<DisplayMode>("get_display_mode").catch(() => "primary" as DisplayMode),
            isAutostartEnabled().catch(() => false),
            invoke<string>("get_global_shortcut").catch(() => "CommandOrControl+Shift+B"),
          ]);
          loadedRaw = {
            general: {
              display: legacyDisplay,
              launchAtLogin: launch,
              toggleShortcut: shortcut,
            },
          };
        }
      } catch {
        loadedRaw = null;
      }
    } else if (typeof localStorage !== "undefined") {
      try {
        const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
        if (raw) loadedRaw = JSON.parse(raw);
      } catch {
        loadedRaw = null;
      }
    }

    const migrated = migrateSettings(loadedRaw);
    set({ settings: migrated, hydrated: true, syncError: null });
    applySettingsToRuntimeStores(migrated);

    const cleanups: Array<() => void> = [];

    if (isTauriRuntime()) {
      let unlisten: UnlistenFn | null = null;
      try {
        unlisten = await listen<unknown>("bnotch://settings-updated", (event) => {
          const next = migrateSettings(event.payload);
          set({ settings: next });
          applySettingsToRuntimeStores(next);
        });
      } catch {
        // Ignore in headless test runtimes
      }
      if (unlisten) {
        cleanups.push(unlisten);
      }
    } else {
      const ch = getSyncChannel();
      if (ch) {
        const handler = (ev: MessageEvent<unknown>) => {
          const next = migrateSettings(ev.data);
          set({ settings: next });
          applySettingsToRuntimeStores(next);
        };
        ch.addEventListener("message", handler);
        cleanups.push(() => ch.removeEventListener("message", handler));
      }
    }

    return () => {
      for (const fn of cleanups) fn();
    };
  },

  updateSettings: async (updater) => {
    const prev = get().settings;
    const next = migrateSettings(updater(prev));
    set({ settings: next, syncError: null });
    applySettingsToRuntimeStores(next);
    await persistSettingsV2(next, prev);
  },

  setDisplayMode: async (mode) => {
    await get().updateSettings((curr) => ({
      ...curr,
      general: { ...curr.general, display: mode },
    }));
  },

  exportJson: () => exportSettingsJson(get().settings),

  importJson: async (jsonText) => {
    const parsed = parseAndMigrateImportedJson(jsonText);
    if (!parsed.ok) {
      set({ syncError: parsed.error });
      return parsed;
    }
    const prev = get().settings;
    set({ settings: parsed.settings, syncError: null });
    applySettingsToRuntimeStores(parsed.settings);
    await persistSettingsV2(parsed.settings, prev);
    return { ok: true };
  },

  resetAll: async () => {
    const prev = get().settings;
    const defaults = createDefaultSettingsV2();
    set({ settings: defaults, syncError: null });
    applySettingsToRuntimeStores(defaults);
    if (isTauriRuntime()) {
      try {
        await invoke("reset_v2_settings");
        await persistSettingsV2(defaults, prev);
      } catch (err: unknown) {
        set({ syncError: err instanceof Error ? err.message : "Reset failed" });
      }
    } else {
      if (typeof localStorage !== "undefined") {
        localStorage.removeItem(LOCAL_STORAGE_KEY);
      }
      getSyncChannel()?.postMessage(defaults);
    }
  },
}));
