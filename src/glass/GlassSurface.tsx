import type {
  CSSProperties,
  KeyboardEvent as ReactKeyboardEvent,
  PointerEvent as ReactPointerEvent,
  ReactNode,
  RefObject,
} from "react";
import { motion, type MotionValue } from "motion/react";
import { REFRACTION_FILTER_ID, SvgRefractionFilter } from "./SvgRefraction";
import { useEffectiveAccessibility, useGlassStore } from "./glassStore";
import { hexToRgba } from "./tokens";
import "./GlassSurface.css";

export interface GlassSurfaceProps {
  shellRef: RefObject<HTMLDivElement | null>;
  isIdle: boolean;
  isGlassMode: boolean;
  clipPath: MotionValue<string>;
  rimClipPath: MotionValue<string>;
  specularBackground: MotionValue<string>;
  scaleTransform: MotionValue<string>;
  contentStyle: CSSProperties;
  children: ReactNode;
  onPointerEnter?: () => void;
  onPointerLeave?: () => void;
  onPointerMove?: (e: ReactPointerEvent<HTMLDivElement>) => void;
  onPointerDown?: (e: ReactPointerEvent<HTMLDivElement>) => void;
  onPointerUp?: (e: ReactPointerEvent<HTMLDivElement>) => void;
  onClick?: () => void;
  onWheel?: (e: React.WheelEvent<HTMLDivElement>) => void;
  onKeyDown?: (e: ReactKeyboardEvent<HTMLDivElement>) => void;
  tabIndex?: number;
  ariaLabel?: string;
  dataState: string;
  dataHovered: string;
}

export function GlassSurface({
  shellRef,
  isIdle,
  isGlassMode,
  clipPath,
  rimClipPath,
  specularBackground,
  scaleTransform,
  contentStyle,
  children,
  onPointerEnter,
  onPointerLeave,
  onPointerMove,
  onPointerDown,
  onPointerUp,
  onClick,
  onWheel,
  onKeyDown,
  tabIndex,
  ariaLabel = "BNotch Dynamic Island",
  dataState,
  dataHovered,
}: GlassSurfaceProps) {
  const tokens = useGlassStore((s) => s.tokens);
  const capabilities = useGlassStore((s) => s.capabilities);
  const forceRefraction = useGlassStore((s) => s.forceRefractionPreview);
  const a11y = useEffectiveAccessibility();

  const isLight = tokens.theme === "light";
  const showGlassLayers = isGlassMode && !isIdle;
  const nativeGlassActive = showGlassLayers && capabilities.native && !a11y.reduceTransparency;
  const useRefraction =
    showGlassLayers &&
    !a11y.reduceTransparency &&
    tokens.refractionStrength > 0 &&
    (capabilities.tier === "B" || forceRefraction);

  const backdropClass = (() => {
    if (!showGlassLayers) {
      return "bnotch-glass-layer bnotch-glass-backdrop bnotch-glass-backdrop--idle";
    }
    if (a11y.reduceTransparency) {
      return isLight
        ? "bnotch-glass-layer bnotch-glass-backdrop bnotch-glass-backdrop--reduce-transparency-light"
        : "bnotch-glass-layer bnotch-glass-backdrop bnotch-glass-backdrop--reduce-transparency-dark";
    }
    if (nativeGlassActive) {
      return "bnotch-glass-layer bnotch-glass-backdrop bnotch-glass-backdrop--native";
    }
    return isLight
      ? "bnotch-glass-layer bnotch-glass-backdrop bnotch-glass-backdrop--fallback-light"
      : "bnotch-glass-layer bnotch-glass-backdrop bnotch-glass-backdrop--fallback";
  })();

  // Keep frost lighter when native macOS/Windows glass sits behind the webview.
  const baseTintOpacity = !showGlassLayers
    ? 0
    : a11y.reduceTransparency
      ? 0.96
      : nativeGlassActive
        ? Math.min(tokens.tintOpacity * 0.35, 0.28)
        : tokens.tintOpacity;

  const effectiveTintOpacity =
    showGlassLayers && a11y.increaseContrast ? Math.max(baseTintOpacity, 0.84) : baseTintOpacity;

  const frostBackdropFilter =
    !showGlassLayers || a11y.reduceTransparency || nativeGlassActive
      ? "none"
      : `blur(${tokens.blurPx}px) saturate(${tokens.saturationPct}%)`;

  const innerShadowValue = !showGlassLayers
    ? "none"
    : `inset 0 1px 1px rgba(255,255,255,${isLight ? 0.45 : 0.16}), inset 0 -10px 22px rgba(0,0,0,${tokens.innerShadowOpacity})`;

  const rimOpacity = !showGlassLayers ? 0.08 : a11y.increaseContrast ? 0.92 : tokens.rimOpacity;

  return (
    <div
      className="bnotch-glass-root"
      data-glass-theme={tokens.theme}
      data-high-contrast={a11y.increaseContrast ? "true" : "false"}
    >
      <SvgRefractionFilter strength={tokens.refractionStrength} enabled={useRefraction} />

      <motion.div
        ref={shellRef}
        className="bnotch-glass-shell"
        role="region"
        aria-label={ariaLabel}
        tabIndex={tabIndex}
        data-testid="bnotch-pill"
        data-state={dataState}
        data-hovered={dataHovered}
        data-glass-tier={capabilities.tier}
        data-glass-active={showGlassLayers ? "true" : "false"}
        style={{
          clipPath,
          transform: scaleTransform,
        }}
        onPointerEnter={onPointerEnter}
        onPointerLeave={onPointerLeave}
        onPointerMove={onPointerMove}
        onPointerDown={onPointerDown}
        onPointerUp={onPointerUp}
        onClick={onClick}
        onWheel={onWheel}
        onKeyDown={onKeyDown}
      >
        {/* 1. Backdrop */}
        <div className={backdropClass} data-testid="glass-layer-backdrop" />

        {/* 2. Refraction */}
        {useRefraction ? (
          <div
            className="bnotch-glass-layer bnotch-glass-refraction"
            data-testid="glass-layer-refraction"
            style={{
              backdropFilter: `url(#${REFRACTION_FILTER_ID}) blur(${Math.max(4, Math.round(tokens.blurPx * 0.45))}px)`,
              WebkitBackdropFilter: `url(#${REFRACTION_FILTER_ID}) blur(${Math.max(4, Math.round(tokens.blurPx * 0.45))}px)`,
              filter: capabilities.tier === "B" ? `url(#${REFRACTION_FILTER_ID})` : undefined,
            }}
          />
        ) : null}

        {/* 3. Frost & Tint */}
        {showGlassLayers ? (
          <div
            className="bnotch-glass-layer bnotch-glass-frost"
            data-testid="glass-layer-frost"
            style={{
              backgroundColor: hexToRgba(tokens.tintColor, effectiveTintOpacity),
              backdropFilter: frostBackdropFilter,
              WebkitBackdropFilter: frostBackdropFilter,
            }}
          />
        ) : null}

        {/* 3.5 Light-Wallpaper Contrast Scrim */}
        {showGlassLayers && isLight && !a11y.reduceTransparency ? (
          <div className="bnotch-glass-layer bnotch-glass-contrast-scrim" />
        ) : null}

        {/* 4. Inner Shadow */}
        <div
          className="bnotch-glass-layer bnotch-glass-inner-shadow"
          data-testid="glass-layer-inner-shadow"
          style={{ boxShadow: innerShadowValue }}
        />

        {/* 5. Specular Rim Highlight (follows pointer via MotionValue radial gradient) */}
        <motion.div
          className="bnotch-glass-rim"
          data-testid="glass-layer-rim"
          style={{
            clipPath: rimClipPath,
            opacity: rimOpacity,
            background: specularBackground,
          }}
        />

        {/* 6. Content */}
        <div
          className="bnotch-glass-content"
          data-testid="glass-layer-content"
          style={contentStyle}
        >
          {children}
        </div>
      </motion.div>
    </div>
  );
}
