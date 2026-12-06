import { useCallback, useEffect, useMemo, useRef } from "react";
import {
  AnimatePresence,
  motion,
  useMotionTemplate,
  useMotionValue,
  useSpring,
  useTransform,
} from "motion/react";
import { GestureRecognizer } from "../engine/gestures";
import { useEngineStore } from "../engine/engineStore";
import { GlassSurface } from "../glass/GlassSurface";
import { insetClipPath, rimRingClipPath } from "../glass/clipPaths";
import { useEffectiveAccessibility, useGlassStore } from "../glass/glassStore";
import { reportHitRect, setKeyboardFocusAllowed, setNativeGlassRegion } from "../lib/tauriBridge";
import { useProviderStore } from "../providers/providerStore";
import { useFilesStore } from "../store/filesStore";
import type { IslandLayout, LogicalRect } from "../types/island";
import type { IslandViewState } from "../engine/stateMachine";
import { CompactSlotView } from "./CompactSlotView";
import { DropAreaOverlay } from "./DropAreaOverlay";
import { ExpandedWidgetGrid } from "./ExpandedWidgetGrid";
import "./IslandContainer.css";

const STAGE_WIDTH = 720;
const STAGE_HEIGHT = 320;

export interface IslandBoxGeometry {
  x: number;
  y: number;
  width: number;
  height: number;
  radius: number;
}

export function computeTargetBox(
  view: IslandViewState,
  layout: IslandLayout,
  radii: { idle: number; peek: number; compact: number; expanded: number },
): IslandBoxGeometry {
  const idle = layout.idle_pill_rect;
  const centerX = idle.x + idle.width / 2;

  switch (view.kind) {
    case "idle":
      return {
        x: idle.x,
        y: idle.y,
        width: idle.width,
        height: idle.height,
        radius: radii.idle,
      };
    case "compact": {
      const width = Math.max(304, idle.width + 136);
      const height = Math.max(38, idle.height);
      return {
        x: centerX - width / 2,
        y: idle.y,
        width,
        height,
        radius: radii.compact,
      };
    }
    case "peek": {
      const width = Math.max(320, idle.width + 150);
      const height = 74;
      return {
        x: centerX - width / 2,
        y: idle.y,
        width,
        height,
        radius: radii.peek,
      };
    }
    case "expanded": {
      const width = 600;
      const height = 272;
      return {
        x: centerX - width / 2,
        y: idle.y,
        width,
        height,
        radius: radii.expanded,
      };
    }
  }
}

export function IslandContainer({ previewMode = false }: { previewMode?: boolean }) {
  const shellRef = useRef<HTMLDivElement | null>(null);
  const recognizerRef = useRef(new GestureRecognizer());
  const rafRef = useRef<number | null>(null);
  const lastIpcRectRef = useRef<LogicalRect | null>(null);
  const lastGlassKeyRef = useRef<string>("");

  const visible = useEngineStore((s) => s.visible);
  const machine = useEngineStore((s) => s.machine);
  const layout = useEngineStore((s) => s.layout);
  const gestureConfig = useEngineStore((s) => s.gestureConfig);
  const dispatch = useEngineStore((s) => s.dispatch);
  const setHitRect = useEngineStore((s) => s.setHitRect);

  const tokens = useGlassStore((s) => s.tokens);
  const a11y = useEffectiveAccessibility();
  const externalDragActive = useFilesStore((s) => s.externalDragActive);
  const dropOverlayManualOpen = useFilesStore((s) => s.dropOverlayManualOpen);
  const setDropOverlayManualOpen = useFilesStore((s) => s.setDropOverlayManualOpen);
  const mediaState = useProviderStore((s) => s.states.media);
  const calendarState = useProviderStore((s) => s.states.calendar);

  const dropModeActive = externalDragActive || dropOverlayManualOpen;
  const view: IslandViewState = useMemo(
    () => (dropModeActive ? { kind: "expanded" } : machine.view),
    [dropModeActive, machine.view],
  );
  const isIdle = view.kind === "idle";
  const isGlassMode = view.kind === "peek" || view.kind === "expanded";

  const keyboardFocusEnabled = view.kind === "expanded" || machine.typingLocked;
  useEffect(() => {
    if (!previewMode) {
      void setKeyboardFocusAllowed(keyboardFocusEnabled);
    }
  }, [keyboardFocusEnabled, previewMode]);

  const targetBox = useMemo(
    () =>
      computeTargetBox(view, layout, {
        idle: tokens.idleRadiusPx,
        peek: tokens.peekRadiusPx,
        compact: tokens.compactRadiusPx,
        expanded: tokens.expandedRadiusPx,
      }),
    [
      view,
      layout,
      tokens.idleRadiusPx,
      tokens.peekRadiusPx,
      tokens.compactRadiusPx,
      tokens.expandedRadiusPx,
    ],
  );

  // MotionValues drive clip-path & transform directly with zero per-frame React re-renders.
  const rawX = useMotionValue(targetBox.x);
  const rawY = useMotionValue(targetBox.y);
  const rawW = useMotionValue(targetBox.width);
  const rawH = useMotionValue(targetBox.height);
  const rawR = useMotionValue(targetBox.radius);

  const springConfig = a11y.reduceMotion
    ? { stiffness: 10000, damping: 1000, mass: 0.1 }
    : tokens.morphSpring;

  const animX = useSpring(rawX, springConfig);
  const animY = useSpring(rawY, springConfig);
  const animW = useSpring(rawW, springConfig);
  const animH = useSpring(rawH, springConfig);
  const animR = useSpring(rawR, springConfig);

  const ptrX = useMotionValue(targetBox.x + targetBox.width / 2);
  const ptrY = useMotionValue(targetBox.y + targetBox.height / 2);
  const smoothPtrX = useSpring(ptrX, tokens.rimSpring);
  const smoothPtrY = useSpring(ptrY, tokens.rimSpring);

  const pressScale = useMotionValue(1);
  const smoothScale = useSpring(pressScale, tokens.morphSpring);
  const scaleTransform = useMotionTemplate`scale(${smoothScale})`;

  const clipPath = useTransform([animX, animY, animW, animH, animR], (vals: number[]) =>
    insetClipPath(vals[0], vals[1], vals[2], vals[3], vals[4], STAGE_WIDTH, STAGE_HEIGHT),
  );

  const rimClipPath = useTransform([animX, animY, animW, animH, animR], (vals: number[]) =>
    rimRingClipPath(vals[0], vals[1], vals[2], vals[3], vals[4], tokens.rimWidthPx),
  );

  const specularBackground = useMotionTemplate`radial-gradient(${tokens.specularRadiusPx}px circle at ${smoothPtrX}px ${smoothPtrY}px, rgba(255, 255, 255, ${tokens.specularIntensity}), rgba(255, 255, 255, 0.08) 60%, transparent 100%)`;

  useEffect(() => {
    rawX.set(targetBox.x);
    rawY.set(targetBox.y);
    rawW.set(targetBox.width);
    rawH.set(targetBox.height);
    rawR.set(targetBox.radius);
  }, [targetBox, rawX, rawY, rawW, rawH, rawR]);

  const flushGeometryToRust = useCallback(() => {
    rafRef.current = null;
    if (!visible) {
      if (lastIpcRectRef.current !== null) {
        lastIpcRectRef.current = null;
        setHitRect(null);
        if (!previewMode) {
          void reportHitRect(null);
          void setNativeGlassRegion({
            enabled: false,
            bounds: null,
            corner_radius: 0,
            is_dark: tokens.theme === "dark",
          });
        }
      }
      return;
    }

    const rect: LogicalRect = {
      x: Math.round(animX.get() * 100) / 100,
      y: Math.round(animY.get() * 100) / 100,
      width: Math.round(animW.get() * 100) / 100,
      height: Math.round(animH.get() * 100) / 100,
    };
    const radius = Math.round(animR.get() * 100) / 100;

    const prev = lastIpcRectRef.current;
    const moved =
      !prev ||
      Math.abs(prev.x - rect.x) > 0.35 ||
      Math.abs(prev.y - rect.y) > 0.35 ||
      Math.abs(prev.width - rect.width) > 0.35 ||
      Math.abs(prev.height - rect.height) > 0.35;

    if (moved) {
      lastIpcRectRef.current = rect;
      setHitRect(rect);
      if (!previewMode) {
        void reportHitRect(rect);
      }
    }

    const glassKey = `${isGlassMode}:${tokens.theme}:${Math.round(rect.x)}:${Math.round(rect.y)}:${Math.round(rect.width)}:${Math.round(rect.height)}:${Math.round(radius)}`;
    if (!previewMode && glassKey !== lastGlassKeyRef.current) {
      lastGlassKeyRef.current = glassKey;
      void setNativeGlassRegion({
        enabled: isGlassMode && !isIdle,
        bounds: isGlassMode && !isIdle ? rect : null,
        corner_radius: radius,
        is_dark: tokens.theme === "dark",
      });
    }
  }, [
    visible,
    animX,
    animY,
    animW,
    animH,
    animR,
    setHitRect,
    previewMode,
    isGlassMode,
    isIdle,
    tokens.theme,
  ]);

  const scheduleFlush = useCallback(() => {
    if (rafRef.current !== null) return;
    if (typeof requestAnimationFrame === "function") {
      rafRef.current = requestAnimationFrame(() => flushGeometryToRust());
    } else {
      flushGeometryToRust();
    }
  }, [flushGeometryToRust]);

  useEffect(() => {
    scheduleFlush();
    const unsubs = [
      animX.on("change", scheduleFlush),
      animY.on("change", scheduleFlush),
      animW.on("change", scheduleFlush),
      animH.on("change", scheduleFlush),
      animR.on("change", scheduleFlush),
    ];
    return () => {
      unsubs.forEach((u) => u());
      if (rafRef.current !== null && typeof cancelAnimationFrame === "function") {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [animX, animY, animW, animH, animR, scheduleFlush, isGlassMode, visible]);

  if (!visible) {
    return null;
  }

  const contentTransition = a11y.reduceMotion
    ? { duration: 0.14 }
    : {
        opacity: { duration: 0.18 },
        transform: { type: "spring" as const, ...tokens.contentSpring },
        filter: { duration: 0.16 },
      };

  const contentKey = dropModeActive
    ? "drop-area"
    : view.kind === "compact"
      ? `compact:${view.activityId}`
      : view.kind === "peek"
        ? `peek:${view.activityId ?? "default"}`
        : view.kind;

  const liveAnnouncement = (() => {
    if (dropModeActive) return "BNotch drop area active. Drop files to run pipelines.";
    if (view.kind === "idle") return "";
    const parts: string[] = [];
    if (view.kind === "expanded") parts.push("BNotch expanded");
    else if (view.kind === "compact") parts.push("BNotch compact activity");
    else if (view.kind === "peek") parts.push("BNotch peek preview");

    if (mediaState.kind === "ready" && mediaState.data.title) {
      parts.push(
        `${mediaState.data.is_playing ? "Playing" : "Paused"}: ${mediaState.data.title}${mediaState.data.artist ? ` by ${mediaState.data.artist}` : ""}`,
      );
    }
    if (calendarState.kind === "ready") {
      const soonEvent = calendarState.data.events.find((e) => e.is_live || e.starts_soon);
      if (soonEvent) {
        parts.push(
          soonEvent.is_live
            ? `In progress: ${soonEvent.title}`
            : `Upcoming event: ${soonEvent.title}`,
        );
      }
    }
    return parts.join(". ");
  })();

  const regionLabel =
    view.kind === "idle" ? "BNotch Dynamic Island" : liveAnnouncement || "BNotch Dynamic Island";

  return (
    <GlassSurface
      shellRef={shellRef}
      isIdle={isIdle}
      isGlassMode={isGlassMode}
      clipPath={clipPath}
      rimClipPath={rimClipPath}
      specularBackground={specularBackground}
      scaleTransform={scaleTransform}
      ariaLabel={regionLabel}
      tabIndex={previewMode ? -1 : 0}
      dataState={view.kind}
      dataHovered={machine.hovered ? "true" : "false"}
      contentStyle={{}}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          if (dropOverlayManualOpen) {
            setDropOverlayManualOpen(false);
          } else if (machine.view.kind === "expanded") {
            dispatch({ type: "typingLock", locked: false });
            dispatch({ type: "swipeUp" });
            if (!previewMode) {
              void setKeyboardFocusAllowed(false);
            }
          }
          return;
        }
        if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) {
          e.preventDefault();
          if (machine.view.kind === "expanded") {
            dispatch({ type: "swipeUp" });
          } else {
            dispatch({ type: "click" });
          }
        }
      }}
      onPointerEnter={() => dispatch({ type: "hover" })}
      onPointerLeave={() => {
        recognizerRef.current.reset();
        pressScale.set(1);
        dispatch({ type: "leave" });
      }}
      onPointerMove={(e) => {
        const bounds = shellRef.current?.getBoundingClientRect();
        if (bounds) {
          ptrX.set(e.clientX - bounds.left);
          ptrY.set(e.clientY - bounds.top);
        }
        const gesture = recognizerRef.current.handlePointerMove(
          {
            x: e.clientX,
            y: e.clientY,
            timestamp: e.timeStamp || performance.now(),
            hovered: machine.hovered,
          },
          gestureConfig,
        );
        if (gesture) {
          dispatch({ type: gesture });
        }
      }}
      onPointerDown={(e) => {
        pressScale.set(0.992);
        recognizerRef.current.handlePointerDown(
          {
            x: e.clientX,
            y: e.clientY,
            timestamp: e.timeStamp || performance.now(),
            hovered: machine.hovered,
          },
          gestureConfig,
        );
      }}
      onPointerUp={() => {
        pressScale.set(1);
        recognizerRef.current.handlePointerUp();
      }}
      onClick={() => {
        if (view.kind !== "expanded") {
          dispatch({ type: "click" });
        }
      }}
      onWheel={(e) => {
        const gesture = recognizerRef.current.handleWheel(
          {
            deltaX: e.deltaX,
            deltaY: e.deltaY,
            ctrlKey: e.ctrlKey,
            timestamp: e.timeStamp || performance.now(),
            hovered: machine.hovered,
          },
          gestureConfig,
        );
        if (gesture) {
          dispatch({ type: gesture });
        }
      }}
    >
      <div
        className="bnotch-slot-stage"
        style={{
          left: `${targetBox.x}px`,
          top: `${targetBox.y}px`,
          width: `${targetBox.width}px`,
          height: `${targetBox.height}px`,
        }}
      >
        <AnimatePresence initial={false}>
          <motion.div
            key={contentKey}
            className="bnotch-state-frame"
            initial={
              a11y.reduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.96, filter: "blur(4px)" }
            }
            animate={
              a11y.reduceMotion ? { opacity: 1 } : { opacity: 1, scale: 1, filter: "blur(0px)" }
            }
            exit={
              a11y.reduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.97, filter: "blur(4px)" }
            }
            transition={contentTransition}
          >
            {dropModeActive ? (
              <DropAreaOverlay />
            ) : (
              <>
                {view.kind === "idle" ? <div className="bnotch-idle-notch-dot" /> : null}
                {view.kind === "peek" ? (
                  <CompactSlotView activityId={view.activityId} isPeeking />
                ) : null}
                {view.kind === "compact" ? (
                  <CompactSlotView activityId={view.activityId} isPeeking={false} />
                ) : null}
                {view.kind === "expanded" ? <ExpandedWidgetGrid /> : null}
              </>
            )}
          </motion.div>
        </AnimatePresence>
        <div
          className="bnotch-sr-only"
          role="status"
          aria-live="polite"
          aria-atomic="true"
          data-testid="bnotch-live-announcer"
        >
          {liveAnnouncement}
        </div>
      </div>
    </GlassSurface>
  );
}
