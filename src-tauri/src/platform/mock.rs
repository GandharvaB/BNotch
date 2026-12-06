use std::sync::{Arc, Mutex};

use tauri::AppHandle;
use tokio::sync::mpsc;

use crate::platform::{
    CalendarProvider, HudProvider, MediaProvider, NotificationProvider, PlatformProviders,
    PowerProvider, ProviderFuture, SystemProvider,
};
use crate::provider_types::{
    CalendarEvent, CalendarInfo, CalendarSnapshot, HudKind, HudSnapshot, MediaControlCommand,
    MediaSnapshot, MockDriverAction, NotificationItem, NotificationSnapshot, PermissionState,
    PowerSnapshot, ProviderState, SystemSnapshot,
};

#[derive(Debug, Clone)]
struct MockTrack {
    id: String,
    title: String,
    artist: String,
    album: String,
    duration_sec: f64,
    dominant: String,
    accent: String,
}

fn default_tracks() -> Vec<MockTrack> {
    vec![
        MockTrack {
            id: "mock-track-1".into(),
            title: "Glass Horizon".into(),
            artist: "Kaito Waves".into(),
            album: "Refraction".into(),
            duration_sec: 214.0,
            dominant: "#1e3a5f".into(),
            accent: "#5eead4".into(),
        },
        MockTrack {
            id: "mock-track-2".into(),
            title: "Midnight Notch".into(),
            artist: "Aurora Synth".into(),
            album: "Silicon Nights".into(),
            duration_sec: 186.0,
            dominant: "#4c1d95".into(),
            accent: "#f472b6".into(),
        },
    ]
}

struct MockSharedState {
    tracks: Vec<MockTrack>,
    track_idx: usize,
    is_playing: bool,
    position_sec: f64,
    calendar_perm: PermissionState,
    calendars: Vec<CalendarInfo>,
    events: Vec<CalendarEvent>,
    power: PowerSnapshot,
    notif_perm: PermissionState,
    notifications_supported: bool,
    notifications: Vec<NotificationItem>,
    system: SystemSnapshot,
    hud_perm: PermissionState,
    hud: HudSnapshot,
    media_subscribers: Vec<mpsc::Sender<ProviderState<MediaSnapshot>>>,
    power_subscribers: Vec<mpsc::Sender<ProviderState<PowerSnapshot>>>,
    notif_subscribers: Vec<mpsc::Sender<ProviderState<NotificationSnapshot>>>,
    system_subscribers: Vec<mpsc::Sender<ProviderState<SystemSnapshot>>>,
    hud_subscribers: Vec<mpsc::Sender<ProviderState<HudSnapshot>>>,
}

impl MockSharedState {
    fn new() -> Self {
        let now = chrono::Utc::now().timestamp_millis();
        Self {
            tracks: default_tracks(),
            track_idx: 0,
            is_playing: false,
            position_sec: 42.0,
            calendar_perm: PermissionState::Granted,
            calendars: vec![CalendarInfo {
                id: "mock-cal-work".into(),
                title: "Engineering".into(),
                color: Some("#38bdf8".into()),
                source: "mock".into(),
            }],
            events: vec![CalendarEvent {
                id: "mock-evt-1".into(),
                calendar_id: "mock-cal-work".into(),
                calendar_name: "Engineering".into(),
                title: "Design Sync".into(),
                start_ms: now + 8 * 60 * 1000,
                end_ms: now + 38 * 60 * 1000,
                all_day: false,
                location: Some("Studio 2".into()),
                url: None,
                color: Some("#38bdf8".into()),
                is_live: false,
                starts_soon: true,
            }],
            power: PowerSnapshot {
                has_battery: true,
                battery_percent: Some(86.0),
                is_charging: false,
                on_ac_power: false,
                time_remaining_min: Some(260),
            },
            notif_perm: PermissionState::Granted,
            notifications_supported: true,
            notifications: vec![NotificationItem {
                id: "mock-notif-1".into(),
                app_name: "Messages".into(),
                title: "Mock Ping".into(),
                body: "Build succeeded on Windows 11".into(),
                timestamp_ms: now,
            }],
            system: SystemSnapshot {
                active_display_id: "mock-primary".into(),
                display_count: 1,
                is_fullscreen_app: false,
                frontmost_app: Some("Code".into()),
                is_awake: true,
            },
            hud_perm: PermissionState::Granted,
            hud: HudSnapshot {
                available: true,
                stub_only: true,
                kind: HudKind::Volume,
                level: 0.65,
                muted: false,
            },
            media_subscribers: Vec::new(),
            power_subscribers: Vec::new(),
            notif_subscribers: Vec::new(),
            system_subscribers: Vec::new(),
            hud_subscribers: Vec::new(),
        }
    }

    fn current_media_snapshot(&self) -> MediaSnapshot {
        let track = &self.tracks[self.track_idx % self.tracks.len()];
        MediaSnapshot {
            track_id: track.id.clone(),
            title: track.title.clone(),
            artist: track.artist.clone(),
            album: track.album.clone(),
            artwork_data_url: None,
            dominant_color: Some(track.dominant.clone()),
            accent_color: Some(track.accent.clone()),
            duration_sec: track.duration_sec,
            position_sec: self.position_sec.clamp(0.0, track.duration_sec),
            is_playing: self.is_playing,
            source_app: "MockPlayer".into(),
            can_play_pause: true,
            can_next: true,
            can_previous: true,
            can_seek: true,
        }
    }

    fn broadcast_media(&mut self) {
        let state = ProviderState::Ready {
            data: self.current_media_snapshot(),
        };
        self.media_subscribers
            .retain(|tx| tx.try_send(state.clone()).is_ok());
    }

    fn broadcast_power(&mut self) {
        let state = ProviderState::Ready {
            data: self.power.clone(),
        };
        self.power_subscribers
            .retain(|tx| tx.try_send(state.clone()).is_ok());
    }

    fn broadcast_system(&mut self) {
        let state = ProviderState::Ready {
            data: self.system.clone(),
        };
        self.system_subscribers
            .retain(|tx| tx.try_send(state.clone()).is_ok());
    }

    fn broadcast_hud(&mut self) {
        let state = ProviderState::Ready {
            data: self.hud.clone(),
        };
        self.hud_subscribers
            .retain(|tx| tx.try_send(state.clone()).is_ok());
    }
}

pub struct MockProviderBundle {
    shared: Arc<Mutex<MockSharedState>>,
}

impl MockProviderBundle {
    pub fn apply_action(
        &self,
        action: MockDriverAction,
    ) -> Result<Option<CalendarSnapshot>, String> {
        let mut guard = self
            .shared
            .lock()
            .map_err(|_| "mock state mutex poisoned".to_string())?;
        let mut cal_update = None;

        match action {
            MockDriverAction::MediaTogglePlay => {
                guard.is_playing = !guard.is_playing;
                guard.broadcast_media();
            }
            MockDriverAction::MediaNextTrack => {
                guard.track_idx = (guard.track_idx + 1) % guard.tracks.len();
                guard.position_sec = 0.0;
                guard.is_playing = true;
                guard.broadcast_media();
            }
            MockDriverAction::MediaPrevTrack => {
                guard.track_idx = if guard.track_idx == 0 {
                    guard.tracks.len() - 1
                } else {
                    guard.track_idx - 1
                };
                guard.position_sec = 0.0;
                guard.is_playing = true;
                guard.broadcast_media();
            }
            MockDriverAction::MediaSetTrack {
                title,
                artist,
                album,
                is_playing,
            } => {
                let idx = guard.track_idx;
                guard.tracks[idx].title = title;
                guard.tracks[idx].artist = artist;
                guard.tracks[idx].album = album;
                guard.is_playing = is_playing;
                guard.broadcast_media();
            }
            MockDriverAction::CalendarTriggerSoon {
                title,
                minutes_from_now,
            } => {
                let now = chrono::Utc::now().timestamp_millis();
                let start = now + minutes_from_now * 60 * 1000;
                guard.events.insert(
                    0,
                    CalendarEvent {
                        id: format!("mock-evt-{now}"),
                        calendar_id: "mock-cal-work".into(),
                        calendar_name: "Engineering".into(),
                        title,
                        start_ms: start,
                        end_ms: start + 30 * 60 * 1000,
                        all_day: false,
                        location: Some("Mock Room".into()),
                        url: None,
                        color: Some("#38bdf8".into()),
                        is_live: minutes_from_now <= 0,
                        starts_soon: minutes_from_now > 0 && minutes_from_now <= 15,
                    },
                );
                cal_update = Some(CalendarSnapshot {
                    calendars: guard.calendars.clone(),
                    events: guard.events.clone(),
                });
            }
            MockDriverAction::PowerSetPlugged {
                on_ac_power,
                battery_percent,
            } => {
                guard.power.on_ac_power = on_ac_power;
                guard.power.is_charging = on_ac_power;
                guard.power.battery_percent = Some(battery_percent);
                guard.broadcast_power();
            }
            MockDriverAction::SystemSetFullscreen {
                is_fullscreen,
                frontmost_app,
            } => {
                guard.system.is_fullscreen_app = is_fullscreen;
                guard.system.frontmost_app = Some(frontmost_app);
                guard.broadcast_system();
            }
            MockDriverAction::HudEmitStub { kind, level, muted } => {
                guard.hud.kind = kind;
                guard.hud.level = level.clamp(0.0, 1.0);
                guard.hud.muted = muted;
                guard.broadcast_hud();
            }
        }

        Ok(cal_update)
    }

    pub fn set_notifications_supported(&self, supported: bool) {
        if let Ok(mut guard) = self.shared.lock() {
            guard.notifications_supported = supported;
        }
    }

    pub fn set_calendar_permission(&self, perm: PermissionState) {
        if let Ok(mut guard) = self.shared.lock() {
            guard.calendar_perm = perm;
        }
    }
}

pub struct MockMediaProvider {
    shared: Arc<Mutex<MockSharedState>>,
}

impl MediaProvider for MockMediaProvider {
    fn snapshot(&self) -> ProviderFuture<'_, ProviderState<MediaSnapshot>> {
        Box::pin(async move {
            let guard = self.shared.lock().ok();
            match guard {
                Some(g) => ProviderState::Ready {
                    data: g.current_media_snapshot(),
                },
                None => ProviderState::Unavailable {
                    reason: "Mock media lock poisoned".into(),
                    fix_hint: "Restart mock provider".into(),
                    permission: None,
                },
            }
        })
    }

    fn control(&self, cmd: MediaControlCommand) -> ProviderFuture<'_, Result<(), String>> {
        Box::pin(async move {
            let mut guard = self
                .shared
                .lock()
                .map_err(|_| "mock media lock poisoned".to_string())?;
            match cmd {
                MediaControlCommand::Play => guard.is_playing = true,
                MediaControlCommand::Pause => guard.is_playing = false,
                MediaControlCommand::Next => {
                    guard.track_idx = (guard.track_idx + 1) % guard.tracks.len();
                    guard.position_sec = 0.0;
                }
                MediaControlCommand::Previous => {
                    guard.track_idx = if guard.track_idx == 0 {
                        guard.tracks.len() - 1
                    } else {
                        guard.track_idx - 1
                    };
                    guard.position_sec = 0.0;
                }
                MediaControlCommand::Seek { position_sec } => {
                    let dur = guard.tracks[guard.track_idx].duration_sec;
                    guard.position_sec = position_sec.clamp(0.0, dur);
                }
            }
            guard.broadcast_media();
            Ok(())
        })
    }

    fn subscribe(
        &self,
        tx: mpsc::Sender<ProviderState<MediaSnapshot>>,
    ) -> ProviderFuture<'_, Result<(), String>> {
        Box::pin(async move {
            let mut guard = self
                .shared
                .lock()
                .map_err(|_| "mock media lock poisoned".to_string())?;
            guard.media_subscribers.push(tx);
            guard.broadcast_media();
            Ok(())
        })
    }
}

pub struct MockCalendarProvider {
    shared: Arc<Mutex<MockSharedState>>,
}

impl CalendarProvider for MockCalendarProvider {
    fn list_calendars(&self) -> ProviderFuture<'_, ProviderState<Vec<CalendarInfo>>> {
        Box::pin(async move {
            let Ok(guard) = self.shared.lock() else {
                return ProviderState::Unavailable {
                    reason: "Mock lock failed".into(),
                    fix_hint: "Retry".into(),
                    permission: None,
                };
            };
            if guard.calendar_perm != PermissionState::Granted {
                return ProviderState::Unavailable {
                    reason: "Mock calendar permission not granted".into(),
                    fix_hint: "Grant calendar access".into(),
                    permission: Some(crate::provider_types::PermissionKind::Calendar),
                };
            }
            ProviderState::Ready {
                data: guard.calendars.clone(),
            }
        })
    }

    fn list_events(
        &self,
        start_ms: i64,
        end_ms: i64,
        _ics_urls: &[String],
    ) -> ProviderFuture<'_, ProviderState<CalendarSnapshot>> {
        Box::pin(async move {
            let Ok(guard) = self.shared.lock() else {
                return ProviderState::Unavailable {
                    reason: "Mock lock failed".into(),
                    fix_hint: "Retry".into(),
                    permission: None,
                };
            };
            if guard.calendar_perm != PermissionState::Granted {
                return ProviderState::Unavailable {
                    reason: "Calendar access denied".into(),
                    fix_hint: "Enable calendar permission in settings".into(),
                    permission: Some(crate::provider_types::PermissionKind::Calendar),
                };
            }
            let filtered = guard
                .events
                .iter()
                .filter(|e| e.end_ms >= start_ms && e.start_ms <= end_ms)
                .cloned()
                .collect();
            ProviderState::Ready {
                data: CalendarSnapshot {
                    calendars: guard.calendars.clone(),
                    events: filtered,
                },
            }
        })
    }

    fn permission_state(&self) -> ProviderFuture<'_, PermissionState> {
        Box::pin(async move {
            self.shared
                .lock()
                .map(|g| g.calendar_perm)
                .unwrap_or(PermissionState::Denied)
        })
    }

    fn request_permission(&self) -> ProviderFuture<'_, PermissionState> {
        Box::pin(async move {
            if let Ok(mut guard) = self.shared.lock() {
                guard.calendar_perm = PermissionState::Granted;
                PermissionState::Granted
            } else {
                PermissionState::Denied
            }
        })
    }
}

pub struct MockPowerProvider {
    shared: Arc<Mutex<MockSharedState>>,
}

impl PowerProvider for MockPowerProvider {
    fn snapshot(&self) -> ProviderFuture<'_, ProviderState<PowerSnapshot>> {
        Box::pin(async move {
            self.shared
                .lock()
                .map(|g| ProviderState::Ready {
                    data: g.power.clone(),
                })
                .unwrap_or(ProviderState::Unavailable {
                    reason: "Mock power unavailable".into(),
                    fix_hint: "Retry".into(),
                    permission: None,
                })
        })
    }

    fn subscribe(
        &self,
        tx: mpsc::Sender<ProviderState<PowerSnapshot>>,
    ) -> ProviderFuture<'_, Result<(), String>> {
        Box::pin(async move {
            let mut guard = self
                .shared
                .lock()
                .map_err(|_| "mock power lock poisoned".to_string())?;
            guard.power_subscribers.push(tx);
            guard.broadcast_power();
            Ok(())
        })
    }
}

pub struct MockNotificationProvider {
    shared: Arc<Mutex<MockSharedState>>,
}

impl NotificationProvider for MockNotificationProvider {
    fn snapshot(&self) -> ProviderFuture<'_, ProviderState<NotificationSnapshot>> {
        Box::pin(async move {
            let Ok(guard) = self.shared.lock() else {
                return ProviderState::Unsupported {
                    reason: "Mock lock failed".into(),
                };
            };
            if !guard.notifications_supported {
                return ProviderState::Unsupported {
                    reason: "Notifications provider is Windows-only".into(),
                };
            }
            if guard.notif_perm != PermissionState::Granted {
                return ProviderState::Unavailable {
                    reason: "Notification listener access not granted".into(),
                    fix_hint: "Enable Windows Notification access".into(),
                    permission: Some(crate::provider_types::PermissionKind::Notifications),
                };
            }
            ProviderState::Ready {
                data: NotificationSnapshot {
                    items: guard.notifications.clone(),
                },
            }
        })
    }

    fn permission_state(&self) -> ProviderFuture<'_, PermissionState> {
        Box::pin(async move {
            self.shared
                .lock()
                .map(|g| {
                    if g.notifications_supported {
                        g.notif_perm
                    } else {
                        PermissionState::Unsupported
                    }
                })
                .unwrap_or(PermissionState::Unsupported)
        })
    }

    fn request_permission(&self) -> ProviderFuture<'_, PermissionState> {
        Box::pin(async move {
            if let Ok(mut guard) = self.shared.lock() {
                if !guard.notifications_supported {
                    return PermissionState::Unsupported;
                }
                guard.notif_perm = PermissionState::Granted;
                PermissionState::Granted
            } else {
                PermissionState::Denied
            }
        })
    }

    fn subscribe(
        &self,
        tx: mpsc::Sender<ProviderState<NotificationSnapshot>>,
    ) -> ProviderFuture<'_, Result<(), String>> {
        Box::pin(async move {
            let snap = self.snapshot().await;
            let _ = tx.try_send(snap);
            if let Ok(mut guard) = self.shared.lock() {
                guard.notif_subscribers.push(tx);
            }
            Ok(())
        })
    }
}

pub struct MockSystemProvider {
    shared: Arc<Mutex<MockSharedState>>,
}

impl SystemProvider for MockSystemProvider {
    fn snapshot(&self, _app: &AppHandle) -> ProviderFuture<'_, ProviderState<SystemSnapshot>> {
        Box::pin(async move {
            self.shared
                .lock()
                .map(|g| ProviderState::Ready {
                    data: g.system.clone(),
                })
                .unwrap_or(ProviderState::Unavailable {
                    reason: "Mock system lock failed".into(),
                    fix_hint: "Retry".into(),
                    permission: None,
                })
        })
    }

    fn subscribe(
        &self,
        _app: AppHandle,
        tx: mpsc::Sender<ProviderState<SystemSnapshot>>,
    ) -> ProviderFuture<'_, Result<(), String>> {
        Box::pin(async move {
            if let Ok(mut guard) = self.shared.lock() {
                guard.system_subscribers.push(tx);
                guard.broadcast_system();
            }
            Ok(())
        })
    }
}

pub struct MockHudProvider {
    shared: Arc<Mutex<MockSharedState>>,
}

impl HudProvider for MockHudProvider {
    fn snapshot(&self) -> ProviderFuture<'_, ProviderState<HudSnapshot>> {
        Box::pin(async move {
            let Ok(guard) = self.shared.lock() else {
                return ProviderState::Unsupported {
                    reason: "Mock HUD lock failed".into(),
                };
            };
            if guard.hud_perm != PermissionState::Granted {
                return ProviderState::Unavailable {
                    reason: "Accessibility permission required for HUD replacement".into(),
                    fix_hint: "Grant Accessibility permission in System Settings".into(),
                    permission: Some(crate::provider_types::PermissionKind::Accessibility),
                };
            }
            ProviderState::Ready {
                data: guard.hud.clone(),
            }
        })
    }

    fn permission_state(&self) -> ProviderFuture<'_, PermissionState> {
        Box::pin(async move {
            self.shared
                .lock()
                .map(|g| g.hud_perm)
                .unwrap_or(PermissionState::Denied)
        })
    }

    fn request_permission(&self) -> ProviderFuture<'_, PermissionState> {
        Box::pin(async move {
            if let Ok(mut guard) = self.shared.lock() {
                guard.hud_perm = PermissionState::Granted;
                PermissionState::Granted
            } else {
                PermissionState::Denied
            }
        })
    }

    fn subscribe(
        &self,
        tx: mpsc::Sender<ProviderState<HudSnapshot>>,
    ) -> ProviderFuture<'_, Result<(), String>> {
        Box::pin(async move {
            if let Ok(mut guard) = self.shared.lock() {
                guard.hud_subscribers.push(tx);
                guard.broadcast_hud();
            }
            Ok(())
        })
    }
}

pub fn create_mock_providers() -> (PlatformProviders, Arc<MockProviderBundle>) {
    let shared = Arc::new(Mutex::new(MockSharedState::new()));
    let providers = PlatformProviders {
        media: Arc::new(MockMediaProvider {
            shared: shared.clone(),
        }),
        calendar: Arc::new(MockCalendarProvider {
            shared: shared.clone(),
        }),
        power: Arc::new(MockPowerProvider {
            shared: shared.clone(),
        }),
        notifications: Arc::new(MockNotificationProvider {
            shared: shared.clone(),
        }),
        system: Arc::new(MockSystemProvider {
            shared: shared.clone(),
        }),
        hud: Arc::new(MockHudProvider {
            shared: shared.clone(),
        }),
    };
    let bundle = Arc::new(MockProviderBundle { shared });
    (providers, bundle)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn mock_media_controls_and_track_switching() {
        let (providers, _) = create_mock_providers();
        let initial = providers.media.snapshot().await;
        let ProviderState::Ready { data } = initial else {
            panic!("expected ready media");
        };
        assert!(!data.is_playing);
        assert_eq!(data.title, "Glass Horizon");

        providers
            .media
            .control(MediaControlCommand::Play)
            .await
            .unwrap();
        providers
            .media
            .control(MediaControlCommand::Next)
            .await
            .unwrap();
        providers
            .media
            .control(MediaControlCommand::Seek { position_sec: 90.0 })
            .await
            .unwrap();

        let ProviderState::Ready { data: updated } = providers.media.snapshot().await else {
            panic!("expected ready media");
        };
        assert!(updated.is_playing);
        assert_eq!(updated.title, "Midnight Notch");
        assert!((updated.position_sec - 90.0).abs() < 1e-6);
    }

    #[tokio::test]
    async fn mock_calendar_permission_gating_and_events() {
        let (providers, bundle) = create_mock_providers();
        bundle.set_calendar_permission(PermissionState::Denied);

        let denied = providers.calendar.list_calendars().await;
        assert!(matches!(denied, ProviderState::Unavailable { .. }));

        let granted = providers.calendar.request_permission().await;
        assert_eq!(granted, PermissionState::Granted);

        let now = chrono::Utc::now().timestamp_millis();
        let ProviderState::Ready { data } = providers
            .calendar
            .list_events(now - 60_000, now + 3_600_000, &[])
            .await
        else {
            panic!("expected ready calendar events");
        };
        assert_eq!(data.events.len(), 1);
        assert!(data.events[0].starts_soon);
    }

    #[tokio::test]
    async fn mock_power_and_notifications_gating() {
        let (providers, bundle) = create_mock_providers();
        bundle
            .apply_action(MockDriverAction::PowerSetPlugged {
                on_ac_power: true,
                battery_percent: 91.0,
            })
            .unwrap();
        let ProviderState::Ready { data: power } = providers.power.snapshot().await else {
            panic!("expected ready power");
        };
        assert!(power.on_ac_power);
        assert_eq!(power.battery_percent, Some(91.0));

        bundle.set_notifications_supported(false);
        assert!(matches!(
            providers.notifications.snapshot().await,
            ProviderState::Unsupported { .. }
        ));
    }
}
