import { create } from "zustand";
import { FALLBACK_LAYOUT } from "../lib/tauriBridge";
import type { DisplayMode, IslandLayout, LogicalRect } from "../types/island";
import { DEFAULT_GESTURE_CONFIG, type GestureConfig } from "./gestures";
import { PluginRegistry } from "./registry";
import {
  createInitialMachineState,
  DEFAULT_ENGINE_CONFIG,
  transitionIsland,
  type EngineConfig,
  type EngineMachineState,
  type IslandEvent,
} from "./stateMachine";
import { clockWidgetPlugin } from "./demos/clockPlugin";
import {
  createTimerWidgetPlugin,
  timerActivityPlugin,
  useDemoTimerStore,
} from "./demos/timerPlugin";
import { registerQuickWidgets } from "../components/widgets/quickWidgetPlugins";

export const islandRegistry = new PluginRegistry();

let inactivityTimerId: number | null = null;
const autoReturnTimerIds = new Map<string, number>();

function clearInactivityTimer(): void {
  if (inactivityTimerId !== null) {
    window.clearTimeout(inactivityTimerId);
    inactivityTimerId = null;
  }
}

function clearAutoReturnTimer(activityId: string): void {
  const existing = autoReturnTimerIds.get(activityId);
  if (existing !== undefined) {
    window.clearTimeout(existing);
    autoReturnTimerIds.delete(activityId);
  }
}

interface EngineStore {
  machine: EngineMachineState;
  engineConfig: EngineConfig;
  gestureConfig: GestureConfig;
  visible: boolean;
  displayMode: DisplayMode;
  layout: IslandLayout;
  hitRect: LogicalRect | null;
  registryRevision: number;
  settingsOpen: boolean;

  dispatch: (event: IslandEvent) => void;
  updateEngineConfig: (partial: Partial<EngineConfig>) => void;
  updateGestureConfig: (partial: Partial<GestureConfig>) => void;
  setVisible: (visible: boolean) => void;
  setDisplayMode: (mode: DisplayMode) => void;
  setLayout: (layout: IslandLayout) => void;
  setHitRect: (rect: LogicalRect | null) => void;
  setSettingsOpen: (open: boolean) => void;
  bumpRegistryRevision: () => void;
}

export const useEngineStore = create<EngineStore>((set, get) => ({
  machine: createInitialMachineState(),
  engineConfig: DEFAULT_ENGINE_CONFIG,
  gestureConfig: DEFAULT_GESTURE_CONFIG,
  visible: true,
  displayMode: "primary",
  layout: FALLBACK_LAYOUT,
  hitRect: null,
  registryRevision: 0,
  settingsOpen: false,

  dispatch: (event) => {
    const prev = get().machine;
    const cfg = get().engineConfig;
    const next = transitionIsland(prev, event, cfg);
    set({ machine: next });

    // Schedule/clear inactivity timeout for expanded & peek states.
    clearInactivityTimer();
    const shouldTimeOut =
      (next.view.kind === "expanded" || next.view.kind === "peek") &&
      !next.hovered &&
      !next.typingLocked;

    if (shouldTimeOut && typeof window !== "undefined") {
      inactivityTimerId = window.setTimeout(() => {
        get().dispatch({ type: "timeout" });
      }, cfg.inactivityTimeoutMs);
    }

    // Handle auto-return timers for newly dismissed active activities.
    for (const id of next.dismissedIds) {
      if (!prev.dismissedIds.includes(id) && cfg.autoReturnDismissed) {
        clearAutoReturnTimer(id);
        if (typeof window !== "undefined") {
          const timerId = window.setTimeout(() => {
            autoReturnTimerIds.delete(id);
            get().dispatch({ type: "autoReturn", activityId: id });
          }, cfg.autoReturnDelayMs);
          autoReturnTimerIds.set(id, timerId);
        }
      }
    }
    for (const id of prev.dismissedIds) {
      if (!next.dismissedIds.includes(id)) {
        clearAutoReturnTimer(id);
      }
    }
  },

  updateEngineConfig: (partial) =>
    set((s) => ({
      engineConfig: { ...s.engineConfig, ...partial },
    })),

  updateGestureConfig: (partial) =>
    set((s) => ({
      gestureConfig: { ...s.gestureConfig, ...partial },
    })),

  setVisible: (visible) =>
    set((s) => ({
      visible,
      machine: visible ? s.machine : createInitialMachineState(),
    })),

  setDisplayMode: (displayMode) => set({ displayMode }),
  setLayout: (layout) => set({ layout }),
  setHitRect: (hitRect) => set({ hitRect }),
  setSettingsOpen: (settingsOpen) => set({ settingsOpen }),
  bumpRegistryRevision: () => set((s) => ({ registryRevision: s.registryRevision + 1 })),
}));

let demosBootstrapped = false;

export function bootstrapEnginePlugins(): void {
  if (demosBootstrapped) return;
  demosBootstrapped = true;

  islandRegistry.subscribe(() => {
    useEngineStore.getState().bumpRegistryRevision();
  });

  islandRegistry.registerActivity(timerActivityPlugin);
  islandRegistry.registerWidget(clockWidgetPlugin);
  islandRegistry.registerWidget(
    createTimerWidgetPlugin({
      onStartActivity: () => {
        useEngineStore.getState().dispatch({
          type: "activityStarted",
          activityId: "demo-timer",
          priority: timerActivityPlugin.priority,
          timestamp: Date.now(),
        });
      },
      onEndActivity: () => {
        useEngineStore.getState().dispatch({
          type: "activityEnded",
          activityId: "demo-timer",
        });
      },
    }),
  );
  registerQuickWidgets(islandRegistry);

  void islandRegistry.hydrate();

  if (typeof window !== "undefined") {
    window.setInterval(() => {
      const timer = useDemoTimerStore.getState();
      if (!timer.running) return;
      const res = timer.tick();
      if (res.finishedTimer) {
        useEngineStore.getState().dispatch({
          type: "activityEnded",
          activityId: "demo-timer",
        });
      }
    }, 1000);
  }
}
