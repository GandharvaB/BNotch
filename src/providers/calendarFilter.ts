import type { CalendarEvent } from "../types/generated";
import type { CalendarSettings } from "../store/settingsSchema";

export function isMultiDayEvent(evt: CalendarEvent): boolean {
  if (evt.end_ms - evt.start_ms >= 24 * 60 * 60 * 1000) {
    return true;
  }
  const s = new Date(evt.start_ms);
  const e = new Date(Math.max(evt.start_ms, evt.end_ms - 1));
  return (
    s.getFullYear() !== e.getFullYear() ||
    s.getMonth() !== e.getMonth() ||
    s.getDate() !== e.getDate()
  );
}

export function filterCalendarEvents(
  events: CalendarEvent[],
  settings: CalendarSettings,
  nowMs = Date.now(),
): CalendarEvent[] {
  const minMs = nowMs - settings.daysBehind * 86_400_000;
  const maxMs = nowMs + settings.daysAhead * 86_400_000;
  const filterSet =
    settings.calendarFilterIds.length > 0 ? new Set(settings.calendarFilterIds) : null;

  return events.filter((evt) => {
    if (filterSet && !filterSet.has(evt.calendar_id)) {
      return false;
    }
    if (!settings.showAllDayEvents && evt.all_day) {
      return false;
    }
    if (!settings.showMultiDayEvents && isMultiDayEvent(evt)) {
      return false;
    }
    if (evt.end_ms < minMs) {
      return false;
    }
    if (evt.start_ms > maxMs) {
      return false;
    }
    return true;
  });
}

export function minutesUntilEvent(startMs: number, nowMs = Date.now()): number {
  return Math.max(0, Math.round((startMs - nowMs) / 60_000));
}
