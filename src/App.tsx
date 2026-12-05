import { useEffect } from "react";
import { MotionConfig } from "motion/react";
import { DebugOverlay } from "./components/DebugOverlay";
import { IslandShell } from "./components/IslandShell";
import { fetchDisplayMode, fetchIslandLayout, subscribeIslandEvents } from "./lib/tauriBridge";
import { useIslandStore } from "./store/islandStore";

export function App() {
  const setLayout = useIslandStore((s) => s.setLayout);
  const setDisplayMode = useIslandStore((s) => s.setDisplayMode);
  const setVisible = useIslandStore((s) => s.setVisible);
  const triggerSettingsStubNotice = useIslandStore((s) => s.triggerSettingsStubNotice);

  useEffect(() => {
    let active = true;

    void fetchIslandLayout().then((layout) => {
      if (active) setLayout(layout);
    });
    void fetchDisplayMode().then((mode) => {
      if (active) setDisplayMode(mode);
    });

    const unlistenPromise = subscribeIslandEvents({
      onLayout: (layout) => setLayout(layout),
      onVisibility: (visible) => setVisible(visible),
      onSettingsStub: () => triggerSettingsStubNotice(),
    });

    return () => {
      active = false;
      void unlistenPromise.then((fns) => fns.forEach((fn) => fn()));
    };
  }, [setLayout, setDisplayMode, setVisible, triggerSettingsStubNotice]);

  return (
    <MotionConfig reducedMotion="user">
      <main className="bnotch-stage">
        <IslandShell />
        <DebugOverlay />
      </main>
    </MotionConfig>
  );
}

export default App;
