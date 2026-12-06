use serde::{Deserialize, Serialize};
use ts_rs::TS;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, TS)]
#[serde(rename_all = "lowercase")]
pub enum ProviderName {
    Media,
    Calendar,
    Power,
    Notifications,
    System,
    Hud,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, TS)]
#[serde(rename_all = "lowercase")]
pub enum PermissionKind {
    Calendar,
    Notifications,
    Accessibility,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
pub enum PermissionState {
    NotDetermined,
    Granted,
    Denied,
    Restricted,
    Unsupported,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct PermissionDescriptor {
    pub kind: PermissionKind,
    pub state: PermissionState,
    pub title: String,
    pub reason: String,
    pub fix_hint: String,
    pub supported_on_current_os: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default, TS)]
#[serde(rename_all = "lowercase")]
pub enum ProviderMode {
    #[default]
    Native,
    Mock,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum ProviderState<T: TS> {
    Disabled,
    Ready {
        data: T,
    },
    Unavailable {
        reason: String,
        fix_hint: String,
        permission: Option<PermissionKind>,
    },
    Unsupported {
        reason: String,
    },
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(tag = "action", rename_all = "camelCase")]
pub enum MediaControlCommand {
    Play,
    Pause,
    Next,
    Previous,
    Seek { position_sec: f64 },
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
pub struct MediaSnapshot {
    pub track_id: String,
    pub title: String,
    pub artist: String,
    pub album: String,
    pub artwork_data_url: Option<String>,
    pub dominant_color: Option<String>,
    pub accent_color: Option<String>,
    pub duration_sec: f64,
    pub position_sec: f64,
    pub is_playing: bool,
    pub source_app: String,
    pub can_play_pause: bool,
    pub can_next: bool,
    pub can_previous: bool,
    pub can_seek: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct CalendarInfo {
    pub id: String,
    pub title: String,
    pub color: Option<String>,
    pub source: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct CalendarEvent {
    pub id: String,
    pub calendar_id: String,
    pub calendar_name: String,
    pub title: String,
    #[ts(type = "number")]
    pub start_ms: i64,
    #[ts(type = "number")]
    pub end_ms: i64,
    pub all_day: bool,
    pub location: Option<String>,
    pub url: Option<String>,
    pub color: Option<String>,
    pub is_live: bool,
    pub starts_soon: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct CalendarSnapshot {
    pub calendars: Vec<CalendarInfo>,
    pub events: Vec<CalendarEvent>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
pub struct PowerSnapshot {
    pub has_battery: bool,
    pub battery_percent: Option<f32>,
    pub is_charging: bool,
    pub on_ac_power: bool,
    pub time_remaining_min: Option<u32>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct NotificationItem {
    pub id: String,
    pub app_name: String,
    pub title: String,
    pub body: String,
    #[ts(type = "number")]
    pub timestamp_ms: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct NotificationSnapshot {
    pub items: Vec<NotificationItem>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct SystemSnapshot {
    pub active_display_id: String,
    pub display_count: u32,
    pub is_fullscreen_app: bool,
    pub frontmost_app: Option<String>,
    pub is_awake: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "lowercase")]
pub enum HudKind {
    Volume,
    Brightness,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
pub struct HudSnapshot {
    pub available: bool,
    pub stub_only: bool,
    pub kind: HudKind,
    pub level: f32,
    pub muted: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(tag = "provider", content = "state", rename_all = "lowercase")]
pub enum ProviderEvent {
    Media(ProviderState<MediaSnapshot>),
    Calendar(ProviderState<CalendarSnapshot>),
    Power(ProviderState<PowerSnapshot>),
    Notifications(ProviderState<NotificationSnapshot>),
    System(ProviderState<SystemSnapshot>),
    Hud(ProviderState<HudSnapshot>),
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
pub struct ProviderEnvelope {
    pub event: ProviderEvent,
    #[ts(type = "number")]
    pub seq: u64,
    #[ts(type = "number")]
    pub timestamp_ms: i64,
    pub mode: ProviderMode,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(tag = "command", rename_all = "camelCase")]
pub enum MockDriverAction {
    MediaTogglePlay,
    MediaNextTrack,
    MediaPrevTrack,
    MediaSetTrack {
        title: String,
        artist: String,
        album: String,
        is_playing: bool,
    },
    CalendarTriggerSoon {
        title: String,
        #[ts(type = "number")]
        minutes_from_now: i64,
    },
    PowerSetPlugged {
        on_ac_power: bool,
        battery_percent: f32,
    },
    SystemSetFullscreen {
        is_fullscreen: bool,
        frontmost_app: String,
    },
    HudEmitStub {
        kind: HudKind,
        level: f32,
        muted: bool,
    },
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
pub enum TrayFileStatus {
    Ok,
    Missing,
    OfflineVolume,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
pub struct TrayFileItem {
    pub id: String,
    pub name: String,
    pub path: String,
    pub original_path: String,
    pub is_copied: bool,
    pub is_dir: bool,
    #[ts(type = "number")]
    pub size_bytes: u64,
    pub is_network_volume: bool,
    pub status: TrayFileStatus,
    pub thumbnail_data_url: Option<String>,
    #[ts(type = "number")]
    pub added_at_ms: i64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum PipelineStep {
    CopyToFolder {
        destination: String,
        overwrite: bool,
    },
    ZipArchive {
        archive_name: String,
        destination: Option<String>,
    },
    RenamePattern {
        pattern: String,
    },
    OpenWithApp {
        app_target: String,
    },
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
pub struct PipelineDefinition {
    pub id: String,
    pub name: String,
    pub description: String,
    pub enabled: bool,
    pub built_in: bool,
    pub steps: Vec<PipelineStep>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
pub struct PipelineRunResult {
    pub pipeline_id: String,
    pub pipeline_name: String,
    pub output_paths: Vec<String>,
    pub summary: String,
}

/// Renders all TypeScript bindings into one consolidated module string.
pub fn render_typescript_bindings() -> String {
    let cfg = ts_rs::Config::default();
    let header = "// AUTO-GENERATED by ts-rs from src-tauri/src/provider_types.rs.\n// Do not edit manually; run `cargo test --manifest-path src-tauri/Cargo.toml` to regenerate.\n\n";
    let decls = [
        ProviderName::decl(&cfg),
        PermissionKind::decl(&cfg),
        PermissionState::decl(&cfg),
        PermissionDescriptor::decl(&cfg),
        ProviderMode::decl(&cfg),
        ProviderState::<()>::decl(&cfg).replace("ProviderState<T = ()>", "ProviderState<T>"),
        MediaControlCommand::decl(&cfg),
        MediaSnapshot::decl(&cfg),
        CalendarInfo::decl(&cfg),
        CalendarEvent::decl(&cfg),
        CalendarSnapshot::decl(&cfg),
        PowerSnapshot::decl(&cfg),
        NotificationItem::decl(&cfg),
        NotificationSnapshot::decl(&cfg),
        SystemSnapshot::decl(&cfg),
        HudKind::decl(&cfg),
        HudSnapshot::decl(&cfg),
        ProviderEvent::decl(&cfg),
        ProviderEnvelope::decl(&cfg),
        MockDriverAction::decl(&cfg),
        TrayFileStatus::decl(&cfg),
        TrayFileItem::decl(&cfg),
        PipelineStep::decl(&cfg),
        PipelineDefinition::decl(&cfg),
        PipelineRunResult::decl(&cfg),
    ];

    let body = decls
        .into_iter()
        .map(|d| format!("export {d}"))
        .collect::<Vec<_>>()
        .join("\n\n");

    format!("{header}{body}\n")
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::Path;

    #[test]
    fn provider_envelope_serializes_cleanly() {
        let env = ProviderEnvelope {
            event: ProviderEvent::Power(ProviderState::Ready {
                data: PowerSnapshot {
                    has_battery: true,
                    battery_percent: Some(84.0),
                    is_charging: true,
                    on_ac_power: true,
                    time_remaining_min: Some(45),
                },
            }),
            seq: 1,
            timestamp_ms: 1_700_000_000_000,
            mode: ProviderMode::Mock,
        };
        let json = serde_json::to_value(&env).expect("serialize envelope");
        assert_eq!(json["event"]["provider"], "power");
        assert_eq!(json["event"]["state"]["kind"], "ready");
        assert_eq!(json["mode"], "mock");
    }

    #[test]
    fn export_typescript_types_to_src() {
        let out_path = Path::new(env!("CARGO_MANIFEST_DIR")).join("../src/types/generated.ts");
        let rendered = render_typescript_bindings();
        assert!(rendered.contains("export type ProviderEvent ="));
        assert!(rendered.contains("export type MediaSnapshot ="));
        assert!(rendered.contains("export type CalendarEvent ="));
        std::fs::write(&out_path, rendered).expect("write src/types/generated.ts");
    }
}
