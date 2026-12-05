import { lazy, Suspense, useEffect } from "react";
import { MotionConfig } from "motion/react";
import { DebugOverlay } from "./components/DebugOverlay";
import { IslandContainer } from "./components/IslandContainer";
import { bootstrapEnginePlugins, useEngineStore } from "./engine/engineStore";
import { refreshGlassCapabilities, syncBrowserMediaPreferences } from "./glass/capabilities";
import { useEffectiveAccessibility, useGlassStore } from "./glass/glassStore";
import { fetchDisplayMode, fetchIslandLayout, subscribeIslandEvents } from "./lib/tauriBridge";
import { startProviderEngineBridge } from "./providers/providerEngineBridge";

const DevGlassLab = import.meta.env.DEV ? lazy(() => import("./glass/GlassLab")) : null;

export function App() {
  const setLayout = useEngineStore((s) => s.setLayout);
  const setDisplayMode = useEngineStore((s) => s.setDisplayMode);
  const setVisible = useEngineStore((s) => s.setVisible);
  const setSettingsOpen = useEngineStore((s) => s.setSettingsOpen);
  const dispatch = useEngineStore((s) => s.dispatch);
  const setCapabilities = useGlassStore((s) => s.setCapabilities);
  const a11y = useEffectiveAccessibility();

  useEffect(() => {
    let active = true;
    bootstrapEnginePlugins();
    const stopProviders = startProviderEngineBridge();

    const stopMediaSync = syncBrowserMediaPreferences();
    void refreshGlassCapabilities();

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
        setSettingsOpen(true);
        dispatch({ type: "click" });
      },
      onGlassCapabilities: (caps) => setCapabilities(caps),
    });

    return () => {
      active = false;
      stopProviders();
      stopMediaSync();
      void unlistenPromise.then((fns) => fns.forEach((fn) => fn()));
    };
  }, [setLayout, setDisplayMode, setVisible, setSettingsOpen, dispatch, setCapabilities]);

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
