import { lazy, Suspense, useEffect } from "react";
import { MotionConfig } from "motion/react";
import "./i18n";
import { DebugOverlay } from "./components/DebugOverlay";
import { IslandContainer } from "./components/IslandContainer";
import { bootstrapEnginePlugins, useEngineStore } from "./engine/engineStore";
import { refreshGlassCapabilities, syncBrowserMediaPreferences } from "./glass/capabilities";
import { useEffectiveAccessibility, useGlassStore } from "./glass/glassStore";
import {
  fetchDisplayMode,
  fetchIslandLayout,
  openSettingsWindow,
  setKeyboardFocusAllowed,
  subscribeIslandEvents,
} from "./lib/tauriBridge";
import { startProviderEngineBridge } from "./providers/providerEngineBridge";
import { useFilesStore } from "./store/filesStore";
import { useSettingsStore } from "./store/settingsStore";

const DevGlassLab = import.meta.env.DEV ? lazy(() => import("./glass/GlassLab")) : null;
const LazySettingsApp = lazy(() => import("./windows/SettingsApp"));

function isSettingsRoute(): boolean {
  if (typeof window === "undefined") return false;
  const params = new URLSearchParams(window.location.search);
  return window.location.pathname === "/settings" || params.get("window") === "settings";
}

export function App() {
  const setLayout = useEngineStore((s) => s.setLayout);
  const setDisplayMode = useEngineStore((s) => s.setDisplayMode);
  const setVisible = useEngineStore((s) => s.setVisible);
  const dispatch = useEngineStore((s) => s.dispatch);
  const setCapabilities = useGlassStore((s) => s.setCapabilities);
  const a11y = useEffectiveAccessibility();

  const onSettingsWindow = isSettingsRoute();

  useEffect(() => {
    let active = true;
    const stopMediaSync = syncBrowserMediaPreferences();
    void refreshGlassCapabilities();
    let stopSettingsSync: (() => void) | null = null;
    void useSettingsStore
      .getState()
      .hydrateSettings()
      .then((unsub) => {
        if (active) stopSettingsSync = unsub;
        else unsub();
      });

    if (onSettingsWindow) {
      document.title = "BNotch Settings";
      bootstrapEnginePlugins();
      const stopProviders = startProviderEngineBridge();
      void useFilesStore.getState().hydrate();
      return () => {
        active = false;
        stopProviders();
        stopSettingsSync?.();
        stopMediaSync();
      };
    }

    bootstrapEnginePlugins();
    const stopProviders = startProviderEngineBridge();
    void useFilesStore.getState().hydrate();

    void fetchIslandLayout().then((layout) => {
      if (active) setLayout(layout);
    });
    void fetchDisplayMode().then((mode) => {
      if (active) setDisplayMode(mode);
    });

    const unlistenPromise = subscribeIslandEvents({
      onLayout: (layout) => setLayout(layout),
      onVisibility: (visible) => setVisible(visible),
      onSettingsStub: () => {
        void openSettingsWindow();
      },
      onGlassCapabilities: (caps) => setCapabilities(caps),
      onToggleHotkey: () => {
        const currentView = useEngineStore.getState().machine.view;
        if (currentView.kind === "expanded") {
          dispatch({ type: "typingLock", locked: false });
          dispatch({ type: "swipeUp" });
          void setKeyboardFocusAllowed(false);
        } else {
          dispatch({ type: "click" });
          void setKeyboardFocusAllowed(true);
        }
      },
      onExternalDrag: (dragActive) => {
        useFilesStore.getState().setExternalDragActive(dragActive);
      },
      onNativeDrop: (paths, logicalX, logicalY) => {
        const hitEl = document.elementFromPoint(logicalX, logicalY);
        const pipelineBtn = hitEl?.closest?.("[data-testid^='drop-pipeline-']");
        const testId = pipelineBtn?.getAttribute("data-testid") ?? "";
        if (testId.startsWith("drop-pipeline-")) {
          const pipeId = testId.slice("drop-pipeline-".length);
          const pipeline = useSettingsStore
            .getState()
            .settings.files.pipelines.find((p) => p.id === pipeId);
          if (pipeline) {
            void useFilesStore.getState().runPipeline(pipeline, paths);
            return;
          }
        }
        void useFilesStore.getState().ingestPaths(paths);
      },
      onNativeDragLeave: () => {
        useFilesStore.getState().setExternalDragActive(false);
      },
    });

    return () => {
      active = false;
      stopProviders();
      stopSettingsSync?.();
      stopMediaSync();
      void unlistenPromise.then((fns) => fns.forEach((fn) => fn()));
    };
  }, [onSettingsWindow, setLayout, setDisplayMode, setVisible, dispatch, setCapabilities]);

  if (onSettingsWindow) {
    return (
      <MotionConfig reducedMotion={a11y.reduceMotion ? "always" : "user"}>
        <Suspense fallback={<div className="bnotch-settings-loading">Loading Settings...</div>}>
          <LazySettingsApp />
        </Suspense>
      </MotionConfig>
    );
  }

  const isGlassLabRoute =
    import.meta.env.DEV &&
    typeof window !== "undefined" &&
    window.location.pathname === "/glass-lab";

  if (isGlassLabRoute && DevGlassLab) {
    return (
      <MotionConfig reducedMotion={a11y.reduceMotion ? "always" : "user"}>
        <Suspense fallback={null}>
          <DevGlassLab />
        </Suspense>
      </MotionConfig>
    );
  }

  return (
    <MotionConfig reducedMotion={a11y.reduceMotion ? "always" : "user"}>
      <main className="bnotch-stage">
        <IslandContainer />
        <DebugOverlay />
      </main>
    </MotionConfig>
  );
}

export default App;
