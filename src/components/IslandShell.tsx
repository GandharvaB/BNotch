import { useCallback, useEffect, useRef } from "react";
import { motion } from "motion/react";
import { rectsEqual, toLogicalHitRect } from "../lib/hitRect";
import { reportHitRect } from "../lib/tauriBridge";
import { useIslandStore } from "../store/islandStore";
import type { LogicalRect } from "../types/island";
import "./IslandShell.css";

const EXPANDED_STUB_WIDTH = 340;
const EXPANDED_STUB_HEIGHT = 124;

const SPRING_TRANSITION = {
  type: "spring" as const,
  stiffness: 420,
  damping: 30,
  mass: 0.8,
};

export function IslandShell() {
  const pillRef = useRef<HTMLDivElement | null>(null);
  const lastSentRef = useRef<LogicalRect | null>(null);

  const visible = useIslandStore((s) => s.visible);
  const hovered = useIslandStore((s) => s.hovered);
  const layout = useIslandStore((s) => s.layout);
  const settingsStubNotice = useIslandStore((s) => s.settingsStubNotice);
  const setHovered = useIslandStore((s) => s.setHovered);
  const setHitRect = useIslandStore((s) => s.setHitRect);

  const syncHitRect = useCallback(() => {
    if (!visible || !pillRef.current) {
      if (lastSentRef.current !== null) {
        lastSentRef.current = null;
        setHitRect(null);
        void reportHitRect(null);
      }
      return;
    }

    const next = toLogicalHitRect(pillRef.current.getBoundingClientRect());
    if (!rectsEqual(next, lastSentRef.current)) {
      lastSentRef.current = next;
      setHitRect(next);
      void reportHitRect(next);
    }
  }, [visible, setHitRect]);

  useEffect(() => {
    syncHitRect();
    if (!pillRef.current || typeof ResizeObserver === "undefined") {
      return;
    }
    const observer = new ResizeObserver(() => syncHitRect());
    observer.observe(pillRef.current);
    return () => observer.disconnect();
  }, [syncHitRect, hovered, layout]);

  if (!visible) {
    return null;
  }

  const idleRect = layout.idle_pill_rect;
  const targetWidth = hovered
    ? Math.max(EXPANDED_STUB_WIDTH, idleRect.width + 120)
    : idleRect.width;
  const targetHeight = hovered
    ? Math.max(EXPANDED_STUB_HEIGHT, idleRect.height + 72)
    : idleRect.height;

  return (
    <div className="bnotch-anchor" style={{ top: `${idleRect.y}px` }}>
      <motion.div
        ref={pillRef}
        className="bnotch-pill"
        data-testid="bnotch-pill"
        data-hovered={hovered ? "true" : "false"}
        initial={false}
        animate={{
          width: targetWidth,
          height: targetHeight,
          borderRadius: hovered ? 24 : 9999,
          backgroundColor: hovered ? "#0a0c12" : "#06070a",
        }}
        transition={SPRING_TRANSITION}
        onPointerEnter={() => setHovered(true)}
        onPointerLeave={() => setHovered(false)}
        onUpdate={() => syncHitRect()}
        onAnimationComplete={() => syncHitRect()}
      >
        {hovered ? (
          <div className="bnotch-pill-content">
            <span className="bnotch-pill-title">BNotch Shell</span>
            <span className="bnotch-pill-subtitle">
              {settingsStubNotice
                ? "Settings panel arrives in Prompt 4"
                : layout.has_hardware_notch
                  ? "Hardware notch detected"
                  : "Simulated top-center pill"}
            </span>
          </div>
        ) : null}
      </motion.div>
    </div>
  );
}
