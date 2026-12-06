import { useEffect, useRef, useState, type CSSProperties } from "react";
import { useTranslation } from "react-i18next";
import type { WidgetRenderContext } from "../engine/registry";
import { sendMediaControl, useProvider } from "../providers/useProvider";
import { useSettingsStore } from "../store/settingsStore";
import { MediaVisualizer, SourceAppIcon } from "./MediaVisualizer";
import { ProviderUnavailableBanner } from "./ProviderUnavailableBanner";

export function formatMediaTime(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

export function MediaCompactLeading() {
  const { data } = useProvider("media");
  const mediaSettings = useSettingsStore((s) => s.settings.media);

  if (!data) {
    return (
      <span className="bnotch-slot-leading">
        <span className="bnotch-pulse-dot" aria-hidden="true" />
        <span>Media</span>
      </span>
    );
  }

  const accent =
    mediaSettings.effectColorMode === "white"
      ? "rgba(255,255,255,0.94)"
      : (data.accent_color ?? undefined);
  const style: CSSProperties | undefined = accent
    ? ({ "--media-accent": accent } as CSSProperties)
    : undefined;

  return (
    <span className="bnotch-slot-leading" style={style} data-testid="media-compact-leading">
      {data.artwork_data_url ? (
        <img
          src={data.artwork_data_url}
          alt={data.album || data.title}
          className="bnotch-media-thumb-sm"
          style={{ borderRadius: `${Math.min(9, mediaSettings.albumCornerRadiusPx)}px` }}
        />
      ) : (
        <span
          className={`bnotch-pulse-dot ${data.is_playing ? "bnotch-pulse-dot--active" : ""}`}
          style={accent ? { background: accent } : undefined}
          aria-hidden="true"
        />
      )}
      <span className="bnotch-truncate">{data.title}</span>
    </span>
  );
}

export function MediaCompactTrailing() {
  const { data } = useProvider("media");
  const mediaSettings = useSettingsStore((s) => s.settings.media);
  if (!data) return null;

  return (
    <span
      className="bnotch-slot-trailing bnotch-media-compact-vis"
      data-testid="media-compact-trailing"
    >
      <MediaVisualizer
        styleMode={mediaSettings.visualizerStyle}
        colorMode={mediaSettings.effectColorMode}
        accentColor={data.accent_color}
        isPlaying={data.is_playing}
        compact
      />
    </span>
  );
}

export function MediaPeekView() {
  const { t } = useTranslation();
  const { data } = useProvider("media");
  const mediaSettings = useSettingsStore((s) => s.settings.media);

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
            style={{ borderRadius: `${Math.min(12, mediaSettings.albumCornerRadiusPx)}px` }}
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
        <MediaVisualizer
          styleMode={mediaSettings.visualizerStyle}
          colorMode={mediaSettings.effectColorMode}
          accentColor={data.accent_color}
          isPlaying={data.is_playing}
          compact
        />
        <button
          type="button"
          className="bnotch-chip-btn"
          aria-label={data.is_playing ? t("media.pause") : t("media.play")}
          onClick={(e) => {
            e.stopPropagation();
            void sendMediaControl({ action: data.is_playing ? "pause" : "play" });
          }}
        >
          {data.is_playing ? t("media.pause") : t("media.play")}
        </button>
        <button
          type="button"
          className="bnotch-chip-btn"
          aria-label={t("media.next")}
          onClick={(e) => {
            e.stopPropagation();
            void sendMediaControl({ action: "next" });
          }}
        >
          {t("media.next")}
        </button>
      </div>
    </div>
  );
}

export function MediaWidgetCard({ ctx }: { ctx: WidgetRenderContext }) {
  const { t } = useTranslation();
  const { state, data, unavailable, isDisabled, refresh, setEnabled } = useProvider("media");
  const mediaSettings = useSettingsStore((s) => s.settings.media);
  const [livePos, setLivePos] = useState(0);
  const [flashing, setFlashing] = useState(false);
  const prevTrackRef = useRef<string | null>(null);

  useEffect(() => {
    setLivePos(data?.position_sec ?? 0);
  }, [data?.position_sec, data?.track_id]);

  useEffect(() => {
    if (!data?.track_id) return;
    if (
      prevTrackRef.current !== null &&
      prevTrackRef.current !== data.track_id &&
      mediaSettings.songChangeFlash
    ) {
      setFlashing(true);
      const timer = window.setTimeout(() => setFlashing(false), 650);
      prevTrackRef.current = data.track_id;
      return () => window.clearTimeout(timer);
    }
    prevTrackRef.current = data.track_id;
    return undefined;
  }, [data?.track_id, mediaSettings.songChangeFlash]);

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
          <span className="bnotch-widget-label">{t("media.title")}</span>
        </div>
        <div className="bnotch-peek-subtitle">{t("media.disabled")}</div>
        <button
          type="button"
          className="bnotch-chip-btn bnotch-chip-btn--primary"
          onClick={() => void setEnabled(true)}
        >
          {t("media.enable")}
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
        <span className="bnotch-widget-label">{t("media.title")}</span>
        <span className="bnotch-peek-subtitle">{t("media.waiting")}</span>
      </div>
    );
  }

  const useWhite = mediaSettings.effectColorMode === "white";
  const tintStyle = {
    "--media-dominant": useWhite
      ? "rgba(255, 255, 255, 0.14)"
      : (data.dominant_color ?? "rgba(255, 255, 255, 0.08)"),
    "--media-accent": useWhite
      ? "rgba(255, 255, 255, 0.94)"
      : (data.accent_color ?? "var(--bnotch-accent)"),
  } as CSSProperties;

  const showArtwork = ctx.settings.showArtwork !== false;
  const shouldMarqueeTitle = data.title.length > 18;
  const shouldMarqueeArtist = `${data.artist}${data.album ? ` — ${data.album}` : ""}`.length > 22;

  return (
    <div
      className={`bnotch-widget-card bnotch-media-card ${flashing ? "bnotch-song-flash" : ""}`}
      style={tintStyle}
      data-testid="media-widget-card"
    >
      <div className="bnotch-widget-header">
        <span className="bnotch-widget-label">{t("media.title")}</span>
        <div className="bnotch-media-header-right">
          <MediaVisualizer
            styleMode={mediaSettings.visualizerStyle}
            colorMode={mediaSettings.effectColorMode}
            accentColor={data.accent_color}
            isPlaying={data.is_playing}
          />
          <span className="bnotch-peek-badge bnotch-source-badge">
            <SourceAppIcon sourceApp={data.source_app} />
            <span>{data.source_app || "Media"}</span>
          </span>
        </div>
      </div>

      <div className="bnotch-media-body">
        {showArtwork && data.artwork_data_url ? (
          <img
            src={data.artwork_data_url}
            alt={data.album || data.title}
            className="bnotch-media-artwork"
            style={{ borderRadius: `${mediaSettings.albumCornerRadiusPx}px` }}
            data-testid="media-artwork-img"
          />
        ) : (
          <div
            className="bnotch-media-artwork bnotch-media-artwork--placeholder"
            style={{ borderRadius: `${mediaSettings.albumCornerRadiusPx}px` }}
          >
            {(data.title[0] ?? "M").toUpperCase()}
          </div>
        )}
        <div className="bnotch-media-info">
          <div className="bnotch-marquee-viewport">
            <div
              className={`bnotch-media-title ${shouldMarqueeTitle ? "bnotch-marquee-track" : ""}`}
              data-testid="media-title"
            >
              {data.title}
            </div>
          </div>
          <div className="bnotch-marquee-viewport">
            <div
              className={`bnotch-peek-subtitle ${shouldMarqueeArtist ? "bnotch-marquee-track" : ""}`}
              data-testid="media-artist"
            >
              {data.artist}
              {data.album ? ` — ${data.album}` : ""}
            </div>
          </div>
          <div className="bnotch-media-scrubber-row">
            <span className="bnotch-media-time">{formatMediaTime(livePos)}</span>
            <input
              type="range"
              min={0}
              max={Math.max(1, Math.round(data.duration_sec))}
              value={Math.min(Math.round(livePos), Math.max(1, Math.round(data.duration_sec)))}
              aria-label={t("media.seek")}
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
          {t("media.prev")}
        </button>
        <button
          type="button"
          className="bnotch-chip-btn bnotch-chip-btn--primary"
          aria-label={data.is_playing ? t("media.pause") : t("media.play")}
          disabled={!data.can_play_pause}
          onClick={() => void sendMediaControl({ action: data.is_playing ? "pause" : "play" })}
        >
          {data.is_playing ? t("media.pause") : t("media.play")}
        </button>
        <button
          type="button"
          className="bnotch-chip-btn"
          aria-label="Next track"
          disabled={!data.can_next}
          onClick={() => void sendMediaControl({ action: "next" })}
        >
          {t("media.next")}
        </button>
      </div>
    </div>
  );
}
