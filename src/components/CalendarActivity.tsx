import { useState } from "react";
import type { WidgetRenderContext } from "../engine/registry";
import { useProviderStore } from "../providers/providerStore";
import {
  addCalendarIcsSubscription,
  removeCalendarIcsSubscription,
  useProvider,
} from "../providers/useProvider";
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
  const urgent = data ? pickUrgentEvent(data.events) : undefined;
  return (
    <span className="bnotch-slot-leading" data-testid="calendar-compact-leading">
      <span className="bnotch-pulse-dot bnotch-pulse-dot--active" aria-hidden="true" />
      <span>{urgent?.is_live ? "LIVE" : "Soon"}</span>
    </span>
  );
}

export function CalendarCompactTrailing() {
  const { data } = useProvider("calendar");
  const urgent = data ? pickUrgentEvent(data.events) : undefined;
  if (!urgent) return null;

  return (
    <span className="bnotch-slot-trailing bnotch-truncate" data-testid="calendar-compact-trailing">
      {urgent.title} ({formatEventTime(urgent.start_ms)})
    </span>
  );
}

export function CalendarPeekView() {
  const { data } = useProvider("calendar");
  const urgent = data ? (pickUrgentEvent(data.events) ?? data.events[0]) : undefined;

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
      <span className="bnotch-peek-badge">{urgent.is_live ? "LIVE" : "Calendar"}</span>
    </div>
  );
}

export function CalendarWidgetCard({ ctx }: { ctx: WidgetRenderContext }) {
  const { data, unavailable, isDisabled, setEnabled, requestPermission, openSettings, refresh } =
    useProvider("calendar");
  const icsUrls = useProviderStore((s) => s.icsUrls);
  const [showIcsInput, setShowIcsInput] = useState(false);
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
          <span className="bnotch-widget-label">Calendar</span>
        </div>
        <div className="bnotch-peek-subtitle">
          Enable Calendar to view upcoming events or subscribe to an ICS feed.
        </div>
        <button
          type="button"
          className="bnotch-chip-btn bnotch-chip-btn--primary"
          onClick={() => void setEnabled(true)}
        >
          Enable Calendar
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

  const events = (data?.events ?? []).slice(0, 3);

  return (
    <div className="bnotch-widget-card" data-testid="calendar-widget-card">
      <div className="bnotch-widget-header">
        <span className="bnotch-widget-label">Calendar</span>
        <button
          type="button"
          className="bnotch-chip-btn"
          onClick={() => setShowIcsInput((v) => !v)}
        >
          {showIcsInput ? "Events" : "+ ICS"}
        </button>
      </div>

      {showIcsInput ? (
        <div className="bnotch-timer-controls">
          <input
            type="url"
            className="bnotch-timer-input"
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
                    Remove
                  </button>
                </div>
              ))}
            </div>
          ) : null}
        </div>
      ) : events.length === 0 ? (
        <div className="bnotch-peek-subtitle">No events scheduled today.</div>
      ) : (
        <div className="bnotch-calendar-list">
          {events.map((evt) => (
            <div key={evt.id} className="bnotch-calendar-row" data-testid="calendar-event-row">
              <div className="bnotch-calendar-row-main">
                <span className="bnotch-calendar-title bnotch-truncate">{evt.title}</span>
                <span className="bnotch-peek-subtitle">{formatEventTime(evt.start_ms)}</span>
              </div>
              {evt.is_live || evt.starts_soon ? (
                <span className="bnotch-peek-badge">{evt.is_live ? "LIVE" : "Soon"}</span>
              ) : null}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
