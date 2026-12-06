import { useTranslation } from "react-i18next";
import { useProvider } from "../../providers/useProvider";

export function BatteryWidget() {
  const { t } = useTranslation();
  const { data } = useProvider("power");

  if (!data) {
    return (
      <div className="bnotch-widget-card" data-testid="battery-widget-card">
        <span className="bnotch-widget-label">{t("widgets.battery.title")}</span>
        <span className="bnotch-peek-subtitle">Reading power state...</span>
      </div>
    );
  }

  const pct = data.battery_percent !== null ? Math.round(data.battery_percent) : null;

  return (
    <div className="bnotch-widget-card" data-testid="battery-widget-card">
      <div className="bnotch-widget-header">
        <span className="bnotch-widget-label">{t("widgets.battery.title")}</span>
        <span className="bnotch-peek-badge">
          {data.on_ac_power ? t("widgets.battery.charging") : t("widgets.battery.onBattery")}
        </span>
      </div>

      <div className="bnotch-clock-time">
        {pct !== null ? `${pct}%` : t("widgets.battery.acPower")}
      </div>

      <div className="bnotch-peek-subtitle">
        {data.time_remaining_min !== null && data.time_remaining_min > 0
          ? t("widgets.battery.remaining", { minutes: data.time_remaining_min })
          : data.on_ac_power
            ? "Connected to external power"
            : "Battery healthy"}
      </div>
    </div>
  );
}

export default BatteryWidget;
