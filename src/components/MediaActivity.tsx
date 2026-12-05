import { useEffect, useState, type CSSProperties } from "react";
import { sendMediaControl, useProvider } from "../providers/useProvider";
import type { WidgetRenderContext } from "../engine/registry";
import { ProviderUnavailableBanner } from "./ProviderUnavailableBanner";

export function formatMediaTime(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

export function MediaCompactLeading() {
  const { data } = useProvider("media");
  if (!data) {
    return (
      <span className="bnotch-slot-leading">
        <span className="bnotch-pulse-dot" aria-hidden="true" />
        <span>Media</span>
      </span>
    );
  }

  const style: CSSProperties | undefined = data.accent_color
    ? ({ "--media-accent": data.accent_color } as CSSProperties)
    : undefined;

  return (
    <span className="bnotch-slot-leading" style={style} data-testid="media-compact-leading">
      {data.artwork_data_url ? (
        <img
          src={data.artwork_data_url}
          alt={data.album || data.title}
          className="bnotch-media-thumb-sm"
        />
      ) : (
        <span
          className={`bnotch-pulse-dot ${data.is_playing ? "bnotch-pulse-dot--active" : ""}`}
          style={data.accent_color ? { background: data.accent_color } : undefined}
          aria-hidden="true"
        />
      )}
      <span className="bnotch-truncate">{data.title}</span>
    </span>
  );
}

export function MediaCompactTrailing() {
  const { data } = useProvider("media");
  if (!data) return null;

  return (
    <span
      className="bnotch-slot-trailing bnotch-truncate"
      style={data.accent_color ? { color: data.accent_color } : undefined}
      data-testid="media-compact-trailing"
    >
      {data.is_playing ? data.artist || data.source_app : "Paused"}
    </span>
  );
}

export function MediaPeekView() {
  const { data } = useProvider("media");
  if (!data) {
    return (
      <div className="bnotch-peek-row">
        <span className="bnotch-widget-label">No active playback</span>
      </div>
    );
  }

  return (
    <div className="bnotch-peek-row" data-testid="media-peek-view">
      <div className="bnotch-media-meta-row">
        {data.artwork_data_url ? (
          <img
            src={data.artwork_data_url}
            alt={data.album || data.title}
            className="bnotch-media-thumb-md"
          />
        ) : null}
        <div className="bnotch-peek-meta">
          <span className="bnotch-widget-label bnotch-truncate">{data.title}</span>
          <span className="bnotch-peek-subtitle bnotch-truncate">
            {data.artist} · {data.source_app}
          </span>
        </div>
      </div>

      <div className="bnotch-timer-actions">
        <button
          type="button"
          className="bnotch-chip-btn"
          aria-label={data.is_playing ? "Pause media" : "Play media"}
          onClick={(e) => {
            e.stopPropagation();
            void sendMediaControl({ action: data.is_playing ? "pause" : "play" });
          }}
        >
          {data.is_playing ? "Pause" : "Play"}
        </button>
        <button
          type="button"
          className="bnotch-chip-btn"
          aria-label="Next track"
          onClick={(e) => {
            e.stopPropagation();
            void sendMediaControl({ action: "next" });
          }}
        >
          Next
        </button>
      </div>
    </div>
  );
}

export function MediaWidgetCard({ ctx }: { ctx: WidgetRenderContext }) {
  const { state, data, unavailable, isDisabled, refresh, setEnabled } = useProvider("media");
  const [livePos, setLivePos] = useState(0);

  useEffect(() => {
    setLivePos(data?.position_sec ?? 0);
  }, [data?.position_sec, data?.track_id]);

  useEffect(() => {
    if (!data?.is_playing) return;
    const id = window.setInterval(() => {
      setLivePos((p) => (data.duration_sec > 0 ? Math.min(data.duration_sec, p + 1) : p + 1));
    }, 1000);
    return () => window.clearInterval(id);
  }, [data?.is_playing, data?.duration_sec]);

  if (isDisabled) {
    return (
      <div className="bnotch-widget-card">
        <div className="bnotch-widget-header">
          <span className="bnotch-widget-label">Now Playing</span>
        </div>
        <div className="bnotch-peek-subtitle">Media provider is disabled.</div>
        <button
          type="button"
          className="bnotch-chip-btn bnotch-chip-btn--primary"
          onClick={() => void setEnabled(true)}
        >
          Enable Media
        </button>
      </div>
    );
  }

  if (unavailable) {
    return (
      <div className="bnotch-widget-card">
        <ProviderUnavailableBanner
          title="Media Unavailable"
          reason={unavailable.reason}
          fixHint={unavailable.fix_hint}
          onRetry={() => void refresh()}
        />
      </div>
    );
  }

  if (state.kind === "unsupported") {
    return null;
  }

  if (!data) {
    return (
      <div className="bnotch-widget-card">
        <span className="bnotch-widget-label">Now Playing</span>
        <span className="bnotch-peek-subtitle">Waiting for playback...</span>
      </div>
    );
  }

  const tintStyle = {
    "--media-dominant": data.dominant_color ?? "rgba(255, 255, 255, 0.08)",
    "--media-accent": data.accent_color ?? "var(--bnotch-accent)",
  } as CSSProperties;

  const showArtwork = ctx.settings.showArtwork !== false;

  return (
    <div
      className="bnotch-widget-card bnotch-media-card"
      style={tintStyle}
      data-testid="media-widget-card"
    >
      <div className="bnotch-widget-header">
        <span className="bnotch-widget-label">Now Playing</span>
        <span className="bnotch-peek-badge">{data.source_app || "Media"}</span>
      </div>

      <div className="bnotch-media-body">
        {showArtwork && data.artwork_data_url ? (
          <img
            src={data.artwork_data_url}
            alt={data.album || data.title}
            className="bnotch-media-artwork"
            data-testid="media-artwork-img"
          />
        ) : (
          <div className="bnotch-media-artwork bnotch-media-artwork--placeholder">
            {(data.title[0] ?? "M").toUpperCase()}
          </div>
        )}
        <div className="bnotch-media-info">
          <div className="bnotch-media-title bnotch-truncate" data-testid="media-title">
            {data.title}
          </div>
          <div className="bnotch-peek-subtitle bnotch-truncate" data-testid="media-artist">
            {data.artist}
            {data.album ? ` — ${data.album}` : ""}
          </div>
          <div className="bnotch-media-scrubber-row">
            <span className="bnotch-media-time">{formatMediaTime(livePos)}</span>
            <input
              type="range"
              min={0}
              max={Math.max(1, Math.round(data.duration_sec))}
              value={Math.min(Math.round(livePos), Math.max(1, Math.round(data.duration_sec)))}
              aria-label="Seek playback position"
              disabled={!data.can_seek || data.duration_sec <= 0}
              onChange={(e) => {
                const pos = Number(e.target.value);
                setLivePos(pos);
                void sendMediaControl({ action: "seek", position_sec: pos });
              }}
              className="bnotch-media-slider"
            />
            <span className="bnotch-media-time">{formatMediaTime(data.duration_sec)}</span>
          </div>
        </div>
      </div>

      <div className="bnotch-timer-actions">
        <button
          type="button"
          className="bnotch-chip-btn"
          aria-label="Previous track"
          disabled={!data.can_previous}
          onClick={() => void sendMediaControl({ action: "previous" })}
        >
          Prev
        </button>
        <button
          type="button"
          className="bnotch-chip-btn bnotch-chip-btn--primary"
          aria-label={data.is_playing ? "Pause" : "Play"}
          disabled={!data.can_play_pause}
          onClick={() => void sendMediaControl({ action: data.is_playing ? "pause" : "play" })}
        >
          {data.is_playing ? "Pause" : "Play"}
        </button>
        <button
          type="button"
          className="bnotch-chip-btn"
          aria-label="Next track"
          disabled={!data.can_next}
          onClick={() => void sendMediaControl({ action: "next" })}
        >
          Next
        </button>
      </div>
    </div>
  );
}
