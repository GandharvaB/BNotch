import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { WidgetRenderContext } from "../engine/registry";
import { filterCalendarEvents, minutesUntilEvent } from "../providers/calendarFilter";
import { useProviderStore } from "../providers/providerStore";
import {
  addCalendarIcsSubscription,
  removeCalendarIcsSubscription,
  useProvider,
} from "../providers/useProvider";
import { useSettingsStore } from "../store/settingsStore";
import type { CalendarEvent } from "../types/generated";
import { ProviderUnavailableBanner } from "./ProviderUnavailableBanner";

function pickUrgentEvent(events: CalendarEvent[]): CalendarEvent | undefined {
  return events.find((e) => e.is_live) ?? events.find((e) => e.starts_soon);
}

function formatEventTime(startMs: number): string {
  const diffMin = Math.round((startMs - Date.now()) / 60_000);
  if (diffMin <= 0) return "Now";
  if (diffMin < 60) return `in ${diffMin}m`;
  return new Date(startMs).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

export function CalendarCompactLeading() {
  const { data } = useProvider("calendar");
  const calSettings = useSettingsStore((s) => s.settings.calendar);
  const filtered = data ? filterCalendarEvents(data.events, calSettings) : [];
  const urgent = pickUrgentEvent(filtered);
  return (
    <span className="bnotch-slot-leading" data-testid="calendar-compact-leading">
      <span className="bnotch-pulse-dot bnotch-pulse-dot--active" aria-hidden="true" />
      <span>{urgent?.is_live ? "LIVE" : "Soon"}</span>
    </span>
  );
}

export function CalendarCompactTrailing() {
  const { data } = useProvider("calendar");
  const calSettings = useSettingsStore((s) => s.settings.calendar);
  const filtered = data ? filterCalendarEvents(data.events, calSettings) : [];
  const urgent = pickUrgentEvent(filtered);
  if (!urgent) return null;

  const mins = minutesUntilEvent(urgent.start_ms);
  const badge = urgent.is_live
    ? "Now"
    : mins <= 60
      ? `in ${mins}m`
      : formatEventTime(urgent.start_ms);

  return (
    <span className="bnotch-slot-trailing bnotch-truncate" data-testid="calendar-compact-trailing">
      {urgent.title} ({badge})
    </span>
  );
}

export function CalendarPeekView() {
  const { data } = useProvider("calendar");
  const calSettings = useSettingsStore((s) => s.settings.calendar);
  const filtered = data ? filterCalendarEvents(data.events, calSettings) : [];
  const urgent = pickUrgentEvent(filtered) ?? filtered[0];

  if (!urgent) {
    return (
      <div className="bnotch-peek-row">
        <span className="bnotch-widget-label">No upcoming events</span>
      </div>
    );
  }

  return (
    <div className="bnotch-peek-row" data-testid="calendar-peek-view">
      <div className="bnotch-peek-meta">
        <span className="bnotch-widget-label bnotch-truncate">{urgent.title}</span>
        <span className="bnotch-peek-subtitle">
          {urgent.calendar_name} · {formatEventTime(urgent.start_ms)}
          {urgent.location ? ` · ${urgent.location}` : ""}
        </span>
      </div>
      <span className="bnotch-peek-badge">
        {urgent.is_live ? "LIVE" : `in ${minutesUntilEvent(urgent.start_ms)}m`}
      </span>
    </div>
  );
}

export function CalendarWidgetCard({ ctx }: { ctx: WidgetRenderContext }) {
  const { t } = useTranslation();
  const { data, unavailable, isDisabled, setEnabled, requestPermission, openSettings, refresh } =
    useProvider("calendar");
  const icsUrls = useProviderStore((s) => s.icsUrls);
  const calSettings = useSettingsStore((s) => s.settings.calendar);
  const updateSettings = useSettingsStore((s) => s.updateSettings);

  const [showIcsInput, setShowIcsInput] = useState(false);
  const [showFilters, setShowFilters] = useState(false);
  const [icsDraft, setIcsDraft] = useState("");
  const [icsError, setIcsError] = useState<string | null>(null);

  const handleAddIcs = async () => {
    setIcsError(null);
    try {
      await addCalendarIcsSubscription(icsDraft);
      setIcsDraft("");
      setShowIcsInput(false);
    } catch (err: unknown) {
      setIcsError(err instanceof Error ? err.message : "Invalid ICS URL");
    }
  };

  if (isDisabled) {
    return (
      <div className="bnotch-widget-card" data-testid="calendar-widget-disabled">
        <div className="bnotch-widget-header">
          <span className="bnotch-widget-label">{t("calendar.title")}</span>
        </div>
        <div className="bnotch-peek-subtitle">{t("calendar.disabled")}</div>
        <button
          type="button"
          className="bnotch-chip-btn bnotch-chip-btn--primary"
          onClick={() => void setEnabled(true)}
        >
          {t("calendar.enable")}
        </button>
      </div>
    );
  }

  if (unavailable) {
    return (
      <div className="bnotch-widget-card" data-testid="calendar-widget-unavailable">
        <ProviderUnavailableBanner
          title="Calendar Unavailable"
          reason={unavailable.reason}
          fixHint={unavailable.fix_hint}
          permission={unavailable.permission}
          onRequestPermission={(kind) => void requestPermission(kind)}
          onOpenSettings={(kind) => void openSettings(kind)}
          onRetry={() => void refresh()}
        />
      </div>
    );
  }

  const calendars = data?.calendars ?? [];
  const filteredEvents = filterCalendarEvents(data?.events ?? [], calSettings);
  const events = filteredEvents.slice(0, 4);

  const toggleCalendarId = (id: string) => {
    void updateSettings((curr) => {
      const exists = curr.calendar.calendarFilterIds.includes(id);
      const next = exists
        ? curr.calendar.calendarFilterIds.filter((x) => x !== id)
        : [...curr.calendar.calendarFilterIds, id];
      return { ...curr, calendar: { ...curr.calendar, calendarFilterIds: next } };
    });
  };

  return (
    <div className="bnotch-widget-card" data-testid="calendar-widget-card">
      <div className="bnotch-widget-header">
        <span className="bnotch-widget-label">
          {t("calendar.title")} (-{calSettings.daysBehind}d/+{calSettings.daysAhead}d)
        </span>
        <div className="bnotch-timer-actions">
          <button
            type="button"
            className={`bnotch-chip-btn ${showFilters ? "bnotch-chip-btn--primary" : ""}`}
            onClick={() => {
              setShowFilters((v) => !v);
              setShowIcsInput(false);
            }}
          >
            Filters
          </button>
          <button
            type="button"
            className="bnotch-chip-btn"
            onClick={() => {
              setShowIcsInput((v) => !v);
              setShowFilters(false);
            }}
          >
            {showIcsInput ? t("calendar.eventsView") : t("calendar.addIcs")}
          </button>
        </div>
      </div>

      {showFilters ? (
        <div className="bnotch-timer-controls" data-testid="calendar-filters-pane">
          <div className="bnotch-settings-row">
            <label className="bnotch-mini-field">
              <input
                type="checkbox"
                checked={calSettings.showAllDayEvents}
                onChange={(e) =>
                  void updateSettings((curr) => ({
                    ...curr,
                    calendar: { ...curr.calendar, showAllDayEvents: e.target.checked },
                  }))
                }
              />
              All-day
            </label>
            <label className="bnotch-mini-field">
              <input
                type="checkbox"
                checked={calSettings.showMultiDayEvents}
                onChange={(e) =>
                  void updateSettings((curr) => ({
                    ...curr,
                    calendar: { ...curr.calendar, showMultiDayEvents: e.target.checked },
                  }))
                }
              />
              Multi-day
            </label>
          </div>
          {calendars.length > 0 ? (
            <div className="bnotch-timer-actions">
              {calendars.map((cal) => {
                const active =
                  calSettings.calendarFilterIds.length === 0 ||
                  calSettings.calendarFilterIds.includes(cal.id);
                return (
                  <button
                    key={cal.id}
                    type="button"
                    className={`bnotch-chip-btn ${active ? "bnotch-chip-btn--primary" : ""}`}
                    onClick={() => toggleCalendarId(cal.id)}
                  >
                    {cal.title}
                  </button>
                );
              })}
            </div>
          ) : null}
        </div>
      ) : showIcsInput ? (
        <div className="bnotch-timer-controls">
          <input
            type="url"
            className="bnotch-timer-input"
            aria-label="ICS feed URL"
            placeholder="https://example.com/calendar.ics"
            value={icsDraft}
            onFocus={() => ctx.setTypingLock(true)}
            onBlur={() => ctx.setTypingLock(false)}
            onChange={(e) => setIcsDraft(e.target.value)}
          />
          {icsError ? <div className="bnotch-error-text">{icsError}</div> : null}
          <div className="bnotch-timer-actions">
            <button
              type="button"
              className="bnotch-chip-btn bnotch-chip-btn--primary"
              onClick={() => void handleAddIcs()}
            >
              Subscribe
            </button>
          </div>
          {icsUrls.length > 0 ? (
            <div className="bnotch-ics-list">
              {icsUrls.map((url) => (
                <div key={url} className="bnotch-ics-item">
                  <span className="bnotch-truncate">{url}</span>
                  <button
                    type="button"
                    className="bnotch-chip-btn"
                    onClick={() => void removeCalendarIcsSubscription(url)}
                  >
                    {t("common.remove")}
                  </button>
                </div>
              ))}
            </div>
          ) : null}
        </div>
      ) : events.length === 0 ? (
        <div className="bnotch-peek-subtitle">{t("calendar.empty")}</div>
      ) : (
        <div className="bnotch-calendar-list">
          {events.map((evt) => (
            <div key={evt.id} className="bnotch-calendar-row" data-testid="calendar-event-row">
              <div className="bnotch-calendar-row-main">
                <span className="bnotch-calendar-title bnotch-truncate">{evt.title}</span>
                <span className="bnotch-peek-subtitle">
                  {evt.calendar_name} · {formatEventTime(evt.start_ms)}
                </span>
              </div>
              {evt.is_live || evt.starts_soon ? (
                <span className="bnotch-peek-badge">
                  {evt.is_live ? t("calendar.live") : `in ${minutesUntilEvent(evt.start_ms)}m`}
                </span>
              ) : null}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
