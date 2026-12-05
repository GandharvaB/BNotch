use std::time::Duration;

use chrono::{DateTime, Local, NaiveDate, NaiveDateTime, TimeZone, Utc};

use crate::provider_types::{CalendarEvent, CalendarInfo};

const ICS_FETCH_TIMEOUT: Duration = Duration::from_secs(5);
const STARTS_SOON_WINDOW_MS: i64 = 15 * 60 * 1000;

#[derive(Debug, Default)]
struct RawVEvent {
    uid: Option<String>,
    summary: Option<String>,
    dtstart: Option<String>,
    dtend: Option<String>,
    duration: Option<String>,
    location: Option<String>,
    url: Option<String>,
    rrule: Option<String>,
}

/// Validates and downloads a user-added ICS calendar feed with a strict 5s timeout.
pub async fn fetch_ics_url(url: &str) -> Result<String, String> {
    let trimmed = url.trim();
    if !(trimmed.starts_with("https://") || trimmed.starts_with("http://")) {
        return Err("ICS URL must start with https:// or http://".into());
    }

    let client = reqwest::Client::builder()
        .timeout(ICS_FETCH_TIMEOUT)
        .build()
        .map_err(|e| format!("failed to build HTTP client: {e}"))?;

    let resp = client
        .get(trimmed)
        .send()
        .await
        .map_err(|e| format!("ICS request failed: {e}"))?;

    if !resp.status().is_success() {
        return Err(format!("ICS server returned HTTP {}", resp.status()));
    }

    resp.text()
        .await
        .map_err(|e| format!("failed to read ICS response body: {e}"))
}

/// Parses an RFC 5545 `.ics` payload and normalizes events overlapping `[range_start_ms, range_end_ms]`.
pub fn parse_ics_events(
    calendar_id: &str,
    default_calendar_name: &str,
    ics_text: &str,
    range_start_ms: i64,
    range_end_ms: i64,
    now_ms: i64,
) -> (CalendarInfo, Vec<CalendarEvent>) {
    let lines = unfold_ics_lines(ics_text);
    let mut cal_name = default_calendar_name.to_string();
    let mut in_event = false;
    let mut current = RawVEvent::default();
    let mut events = Vec::new();

    for line in lines {
        if line == "BEGIN:VEVENT" {
            in_event = true;
            current = RawVEvent::default();
            continue;
        }
        if line == "END:VEVENT" {
            if in_event {
                expand_raw_event(
                    calendar_id,
                    &cal_name,
                    &current,
                    range_start_ms,
                    range_end_ms,
                    now_ms,
                    &mut events,
                );
                in_event = false;
            }
            continue;
        }

        let Some((key_raw, val_raw)) = line.split_once(':') else {
            continue;
        };
        let key = key_raw.split(';').next().unwrap_or(key_raw).trim();
        let val = unescape_ics_text(val_raw.trim());

        if !in_event {
            if key == "X-WR-CALNAME" && !val.is_empty() {
                cal_name = val;
            }
            continue;
        }

        match key {
            "UID" => current.uid = Some(val),
            "SUMMARY" => current.summary = Some(val),
            "DTSTART" => current.dtstart = Some(val_raw.trim().to_string()),
            "DTEND" => current.dtend = Some(val_raw.trim().to_string()),
            "DURATION" => current.duration = Some(val),
            "LOCATION" if !val.is_empty() => current.location = Some(val),
            "URL" if !val.is_empty() => current.url = Some(val),
            "RRULE" if !val.is_empty() => current.rrule = Some(val),
            _ => {}
        }
    }

    events.sort_by_key(|e| e.start_ms);

    let info = CalendarInfo {
        id: calendar_id.to_string(),
        title: cal_name,
        color: Some("#38bdf8".into()),
        source: "ics".into(),
    };

    (info, events)
}

fn unfold_ics_lines(input: &str) -> Vec<String> {
    let normalized = input.replace("\r\n", "\n");
    let mut out: Vec<String> = Vec::new();
    for raw in normalized.split('\n') {
        if let Some(rest) = raw.strip_prefix(' ').or_else(|| raw.strip_prefix('\t')) {
            if let Some(last) = out.last_mut() {
                last.push_str(rest);
            }
        } else {
            let trimmed = raw.trim_end_matches('\r').to_string();
            if !trimmed.is_empty() {
                out.push(trimmed);
            }
        }
    }
    out
}

fn unescape_ics_text(s: &str) -> String {
    s.replace("\\n", " ")
        .replace("\\N", " ")
        .replace("\\,", ",")
        .replace("\\;", ";")
        .replace("\\\\", "\\")
}

fn expand_raw_event(
    calendar_id: &str,
    calendar_name: &str,
    raw: &RawVEvent,
    range_start_ms: i64,
    range_end_ms: i64,
    now_ms: i64,
    out: &mut Vec<CalendarEvent>,
) {
    let Some(dtstart_str) = raw.dtstart.as_deref() else {
        return;
    };
    let Some((start_ms, all_day)) = parse_ics_datetime(dtstart_str) else {
        return;
    };

    let duration_ms = raw
        .dtend
        .as_deref()
        .and_then(parse_ics_datetime)
        .map(|(end_ms, _)| (end_ms - start_ms).max(0))
        .or_else(|| raw.duration.as_deref().and_then(parse_ics_duration_ms))
        .unwrap_or(if all_day { 86_400_000 } else { 3_600_000 });

    let title = raw
        .summary
        .clone()
        .unwrap_or_else(|| "Untitled Event".to_string());
    let base_uid = raw
        .uid
        .clone()
        .unwrap_or_else(|| format!("{calendar_id}-{start_ms}"));

    if let Some(rrule) = raw.rrule.as_deref() {
        let instances = expand_simple_rrule(start_ms, rrule, range_end_ms);
        for (idx, occ_start) in instances.into_iter().enumerate() {
            let occ_end = occ_start + duration_ms;
            if occ_end >= range_start_ms && occ_start <= range_end_ms {
                out.push(build_event(
                    format!("{base_uid}#{idx}"),
                    calendar_id,
                    calendar_name,
                    &title,
                    occ_start,
                    occ_end,
                    all_day,
                    raw,
                    now_ms,
                ));
            }
        }
        return;
    }

    let end_ms = start_ms + duration_ms;
    if end_ms >= range_start_ms && start_ms <= range_end_ms {
        out.push(build_event(
            base_uid,
            calendar_id,
            calendar_name,
            &title,
            start_ms,
            end_ms,
            all_day,
            raw,
            now_ms,
        ));
    }
}

#[allow(clippy::too_many_arguments)]
fn build_event(
    id: String,
    calendar_id: &str,
    calendar_name: &str,
    title: &str,
    start_ms: i64,
    end_ms: i64,
    all_day: bool,
    raw: &RawVEvent,
    now_ms: i64,
) -> CalendarEvent {
    let is_live = now_ms >= start_ms && now_ms < end_ms;
    let delta = start_ms - now_ms;
    let starts_soon = delta > 0 && delta <= STARTS_SOON_WINDOW_MS;

    CalendarEvent {
        id,
        calendar_id: calendar_id.to_string(),
        calendar_name: calendar_name.to_string(),
        title: title.to_string(),
        start_ms,
        end_ms,
        all_day,
        location: raw.location.clone(),
        url: raw.url.clone(),
        color: Some("#38bdf8".into()),
        is_live,
        starts_soon,
    }
}

fn expand_simple_rrule(start_ms: i64, rrule: &str, range_end_ms: i64) -> Vec<i64> {
    let mut freq = None;
    let mut interval: i64 = 1;
    let mut count: Option<usize> = None;
    let mut until_ms: Option<i64> = None;

    for part in rrule.split(';') {
        if let Some((k, v)) = part.split_once('=') {
            match k.trim() {
                "FREQ" => freq = Some(v.trim()),
                "INTERVAL" => interval = v.trim().parse::<i64>().unwrap_or(1).max(1),
                "COUNT" => count = v.trim().parse::<usize>().ok(),
                "UNTIL" => until_ms = parse_ics_datetime(v.trim()).map(|(t, _)| t),
                _ => {}
            }
        }
    }

    let step_ms = match freq {
        Some("DAILY") => 86_400_000 * interval,
        Some("WEEKLY") => 7 * 86_400_000 * interval,
        _ => return vec![start_ms],
    };

    let limit_ms = until_ms.map(|u| u.min(range_end_ms)).unwrap_or(range_end_ms);
    let max_items = count.unwrap_or(64).min(128);
    let mut out = Vec::new();
    let mut cur = start_ms;
    while cur <= limit_ms && out.len() < max_items {
        out.push(cur);
        cur += step_ms;
    }
    out
}

/// Parses `YYYYMMDD`, `YYYYMMDDTHHMMSSZ`, or `YYYYMMDDTHHMMSS` into `(epoch_ms, all_day)`.
pub fn parse_ics_datetime(raw: &str) -> Option<(i64, bool)> {
    let clean = raw.trim();
    if clean.len() == 8 && clean.chars().all(|c| c.is_ascii_digit()) {
        let date = NaiveDate::parse_from_str(clean, "%Y%m%d").ok()?;
        let dt = date.and_hms_opt(0, 0, 0)?;
        let local_dt = Local.from_local_datetime(&dt).earliest()?;
        return Some((local_dt.timestamp_millis(), true));
    }

    if let Some(utc_str) = clean.strip_suffix('Z') {
        let naive = NaiveDateTime::parse_from_str(utc_str, "%Y%m%dT%H%M%S").ok()?;
        let dt: DateTime<Utc> = Utc.from_utc_datetime(&naive);
        return Some((dt.timestamp_millis(), false));
    }

    let naive = NaiveDateTime::parse_from_str(clean, "%Y%m%dT%H%M%S").ok()?;
    let local_dt = Local.from_local_datetime(&naive).earliest()?;
    Some((local_dt.timestamp_millis(), false))
}

fn parse_ics_duration_ms(raw: &str) -> Option<i64> {
    // Handles common ISO 8601 durations like PT30M, PT1H15M, P1D
    let s = raw.strip_prefix('P')?;
    let (days_part, time_part) = match s.split_once('T') {
        Some((d, t)) => (d, Some(t)),
        None => (s, None),
    };
    let mut total_sec: i64 = 0;
    if let Some(days) = days_part.strip_suffix('D') {
        total_sec += days.parse::<i64>().ok()? * 86_400;
    }
    if let Some(t) = time_part {
        let mut num_buf = String::new();
        for ch in t.chars() {
            if ch.is_ascii_digit() {
                num_buf.push(ch);
            } else {
                let n = num_buf.parse::<i64>().unwrap_or(0);
                num_buf.clear();
                match ch {
                    'H' => total_sec += n * 3600,
                    'M' => total_sec += n * 60,
                    'S' => total_sec += n,
                    _ => {}
                }
            }
        }
    }
    Some(total_sec * 1000)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_unfolded_utc_and_weekly_rrule_events() {
        let ics = concat!(
            "BEGIN:VCALENDAR\r\n",
            "X-WR-CALNAME:Engineering\r\n",
            "BEGIN:VEVENT\r\n",
            "UID:standup-1\r\n",
            "SUMMARY:Daily \r\n",
            " Sync\r\n",
            "DTSTART:20261206T090000Z\r\n",
            "DURATION:PT30M\r\n",
            "RRULE:FREQ=DAILY;COUNT=3\r\n",
            "LOCATION:Room\\, A\r\n",
            "END:VEVENT\r\n",
            "END:VCALENDAR\r\n",
        );

        let day1_start = parse_ics_datetime("20261206T090000Z").unwrap().0;
        let range_end = parse_ics_datetime("20261210T000000Z").unwrap().0;
        let now_ms = day1_start - 5 * 60 * 1000; // 5 minutes before first occurrence

        let (info, events) = parse_ics_events(
            "ics-0",
            "Fallback",
            ics,
            day1_start - 3_600_000,
            range_end,
            now_ms,
        );

        assert_eq!(info.title, "Engineering");
        assert_eq!(events.len(), 3);
        assert_eq!(events[0].title, "Daily Sync");
        assert_eq!(events[0].location.as_deref(), Some("Room, A"));
        assert!(events[0].starts_soon);
        assert!(!events[0].is_live);
        assert_eq!(events[0].end_ms - events[0].start_ms, 30 * 60 * 1000);
    }

    #[test]
    fn computes_is_live_for_ongoing_event() {
        let ics = "\
BEGIN:VCALENDAR
BEGIN:VEVENT
UID:live-1
SUMMARY:Live Review
DTSTART:20261206T100000Z
DTEND:20261206T110000Z
END:VEVENT
END:VCALENDAR";

        let start = parse_ics_datetime("20261206T100000Z").unwrap().0;
        let (_, events) = parse_ics_events(
            "ics-1",
            "Work",
            ics,
            start - 1000,
            start + 7_200_000,
            start + 60_000,
        );
        assert_eq!(events.len(), 1);
        assert!(events[0].is_live);
        assert!(!events[0].starts_soon);
    }

    #[tokio::test]
    async fn rejects_non_http_ics_urls_without_network() {
        let err = fetch_ics_url("file:///etc/passwd").await.unwrap_err();
        assert!(err.contains("https://"));
    }
}
