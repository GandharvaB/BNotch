import { useEffect, useState } from "react";
import type { WidgetPlugin } from "../registry";

function ClockWidgetBody({
  format24h,
  showSeconds,
  onToggleFormat,
}: {
  format24h: boolean;
  showSeconds: boolean;
  onToggleFormat: () => void;
}) {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const intervalMs = showSeconds ? 1000 : 15000;
    const id = window.setInterval(() => setNow(new Date()), intervalMs);
    return () => window.clearInterval(id);
  }, [showSeconds]);

  const timeStr = now.toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
    second: showSeconds ? "2-digit" : undefined,
    hour12: !format24h,
  });

  const dateStr = now.toLocaleDateString([], {
    weekday: "short",
    month: "short",
    day: "numeric",
  });

  return (
    <div className="bnotch-widget-card bnotch-clock-card">
      <div className="bnotch-widget-header">
        <span className="bnotch-widget-label">Clock</span>
        <button
          type="button"
          className="bnotch-chip-btn"
          onClick={onToggleFormat}
          title="Toggle 12h / 24h"
        >
          {format24h ? "24H" : "12H"}
        </button>
      </div>
      <div className="bnotch-clock-time">{timeStr}</div>
      <div className="bnotch-clock-date">{dateStr}</div>
    </div>
  );
}

export const clockWidgetPlugin: WidgetPlugin = {
  id: "demo-clock",
  name: "Clock",
  cellWidth: 2,
  settingsSchema: {
    format24h: {
      type: "boolean",
      label: "24-hour clock",
      default: false,
    },
    showSeconds: {
      type: "boolean",
      label: "Show seconds",
      default: true,
    },
  },
  renderExpanded: ({ settings, onUpdateSetting }) => {
    const format24h = Boolean(settings.format24h);
    const showSeconds = Boolean(settings.showSeconds);
    return (
      <ClockWidgetBody
        format24h={format24h}
        showSeconds={showSeconds}
        onToggleFormat={() => onUpdateSetting("format24h", !format24h)}
      />
    );
  },
};
