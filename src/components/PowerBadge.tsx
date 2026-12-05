import { useProvider } from "../providers/useProvider";

export function PowerBadge() {
  const { data } = useProvider("power");
  if (!data) return null;

  if (!data.has_battery) {
    return (
      <span className="bnotch-power-pill" data-testid="bnotch-power-badge">
        AC Power
      </span>
    );
  }

  const pct = data.battery_percent ?? 0;
  const label = data.on_ac_power
    ? data.is_charging
      ? `Charging ${pct}%`
      : `Plugged ${pct}%`
    : `${pct}%`;

  return (
    <span
      className={`bnotch-power-pill ${data.on_ac_power ? "bnotch-power-pill--charging" : ""}`}
      data-testid="bnotch-power-badge"
    >
      {data.on_ac_power ? "Plug " : "Batt "}
      {label}
    </span>
  );
}

export function PowerCompactLeading() {
  const { data } = useProvider("power");
  const charging = data?.on_ac_power ?? false;
  return (
    <span className="bnotch-slot-leading">
      <span
        className={`bnotch-pulse-dot ${charging ? "bnotch-pulse-dot--active" : ""}`}
        aria-hidden="true"
      />
      <span>{charging ? "Power Connected" : "Battery"}</span>
    </span>
  );
}

export function PowerCompactTrailing() {
  const { data } = useProvider("power");
  const pct = data?.battery_percent;
  return (
    <span className="bnotch-slot-trailing">
      {pct !== null && pct !== undefined ? `${pct}%` : "AC"}
    </span>
  );
}
