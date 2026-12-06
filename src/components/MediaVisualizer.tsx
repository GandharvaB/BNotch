import type { EffectColorMode, VisualizerStyle } from "../store/settingsSchema";

export function SourceAppIcon({ sourceApp }: { sourceApp: string }) {
  const lower = sourceApp.toLowerCase();
  const label = sourceApp || "Media Player";

  if (lower.includes("spotify")) {
    return (
      <svg
        width="14"
        height="14"
        viewBox="0 0 16 16"
        aria-label={label}
        role="img"
        className="bnotch-source-icon"
      >
        <circle cx="8" cy="8" r="7" fill="none" stroke="currentColor" strokeWidth="1.4" />
        <path
          d="M4.2 6.2c2.5-.8 5.4-.6 7.6.5M4.8 8.6c2-.6 4.4-.4 6.2.4M5.4 10.9c1.5-.4 3.2-.3 4.6.3"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.3"
          strokeLinecap="round"
        />
      </svg>
    );
  }

  if (lower.includes("chrome") || lower.includes("edge") || lower.includes("safari")) {
    return (
      <svg
        width="14"
        height="14"
        viewBox="0 0 16 16"
        aria-label={label}
        role="img"
        className="bnotch-source-icon"
      >
        <circle cx="8" cy="8" r="6.5" fill="none" stroke="currentColor" strokeWidth="1.4" />
        <circle cx="8" cy="8" r="2.3" fill="currentColor" />
      </svg>
    );
  }

  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 16 16"
      aria-label={label}
      role="img"
      className="bnotch-source-icon"
    >
      <path
        d="M6 12.2V4.3l6.5-1.5v7.9"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="4.5" cy="12.2" r="1.7" fill="currentColor" />
      <circle cx="11" cy="10.8" r="1.7" fill="currentColor" />
    </svg>
  );
}

export function MediaVisualizer({
  styleMode,
  colorMode,
  accentColor,
  isPlaying,
  compact = false,
}: {
  styleMode: VisualizerStyle;
  colorMode: EffectColorMode;
  accentColor: string | null;
  isPlaying: boolean;
  compact?: boolean;
}) {
  const color =
    colorMode === "white" ? "rgba(255, 255, 255, 0.94)" : accentColor || "var(--bnotch-accent)";

  if (styleMode === "pulse") {
    return (
      <span
        className={`bnotch-vis-pulse ${isPlaying ? "is-playing" : ""} ${compact ? "is-compact" : ""}`}
        style={{ color }}
        data-testid="media-visualizer-pulse"
        aria-hidden="true"
      >
        <span className="bnotch-vis-pulse-ring" />
        <span className="bnotch-vis-pulse-core" />
      </span>
    );
  }

  if (styleMode === "waves") {
    return (
      <span
        className={`bnotch-vis-waves ${isPlaying ? "is-playing" : ""} ${compact ? "is-compact" : ""}`}
        style={{ color }}
        data-testid="media-visualizer-waves"
        aria-hidden="true"
      >
        <svg viewBox="0 0 32 14" width="28" height="12">
          <path
            d="M1 7 Q 5 2, 9 7 T 17 7 T 25 7 T 31 7"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            className="bnotch-vis-wave-path"
          />
        </svg>
      </span>
    );
  }

  return (
    <span
      className={`bnotch-vis-bars ${isPlaying ? "is-playing" : ""} ${compact ? "is-compact" : ""}`}
      style={{ color }}
      data-testid="media-visualizer-bars"
      aria-hidden="true"
    >
      <span className="bnotch-vis-bar bnotch-vis-bar--1" />
      <span className="bnotch-vis-bar bnotch-vis-bar--2" />
      <span className="bnotch-vis-bar bnotch-vis-bar--3" />
      <span className="bnotch-vis-bar bnotch-vis-bar--4" />
    </span>
  );
}
