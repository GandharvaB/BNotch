use std::collections::HashMap;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, RwLock};
use std::time::Duration;

use tauri::{AppHandle, Emitter};
use tokio::sync::mpsc;

use crate::permissions;
use crate::platform::mock::{create_mock_providers, MockProviderBundle};
use crate::platform::{PlatformBackend, PlatformProviders};
use crate::provider_types::{
    MediaControlCommand, MockDriverAction, PermissionDescriptor, PermissionKind, PermissionState,
    ProviderEnvelope, ProviderEvent, ProviderMode, ProviderName, ProviderState,
};
use crate::settings;

pub const PROVIDER_EVENT_CHANNEL: &str = "bnotch://provider-event";
const CALENDAR_REFRESH_INTERVAL: Duration = Duration::from_secs(60);

pub struct ProviderManager {
    app: AppHandle,
    backend: Arc<dyn PlatformBackend>,
    native: PlatformProviders,
    mock: PlatformProviders,
    mock_bundle: Arc<MockProviderBundle>,
    mode: RwLock<ProviderMode>,
    enabled: RwLock<HashMap<ProviderName, bool>>,
    ics_urls: RwLock<Vec<String>>,
    calendar_range_days: RwLock<(i64, i64)>,
    seq: AtomicU64,
    started_native_streams: RwLock<bool>,
    started_mock_streams: RwLock<bool>,
}

impl ProviderManager {
    pub fn new(app: AppHandle, backend: Arc<dyn PlatformBackend>) -> Arc<Self> {
        let native = backend.create_providers(&app);
        let (mock, mock_bundle) = create_mock_providers();
        let initial_mode = if std::env::var("BNOTCH_MOCK_PROVIDERS").as_deref() == Ok("1") {
            ProviderMode::Mock
        } else {
            ProviderMode::Native
        };
        let initial_enabled = settings::load_enabled_providers(&app);
        let initial_ics = settings::load_ics_urls(&app);
        let initial_range = settings::load_calendar_range(&app);

        Arc::new(Self {
            app,
            backend,
            native,
            mock,
            mock_bundle,
            mode: RwLock::new(initial_mode),
            enabled: RwLock::new(initial_enabled),
            ics_urls: RwLock::new(initial_ics),
            calendar_range_days: RwLock::new(initial_range),
            seq: AtomicU64::new(1),
            started_native_streams: RwLock::new(false),
            started_mock_streams: RwLock::new(false),
        })
    }

    pub fn active_mode(&self) -> ProviderMode {
        self.mode.read().map(|g| *g).unwrap_or(ProviderMode::Native)
    }

    pub fn active_providers(&self) -> PlatformProviders {
        match self.active_mode() {
            ProviderMode::Native => self.native.clone(),
            ProviderMode::Mock => self.mock.clone(),
        }
    }

    pub fn is_enabled(&self, name: ProviderName) -> bool {
        self.enabled
            .read()
            .ok()
            .and_then(|g| g.get(&name).copied())
            .unwrap_or(false)
    }

    pub fn start(self: &Arc<Self>) {
        self.ensure_streams_started(self.active_mode());
        let mgr = self.clone();
        tauri::async_runtime::spawn(async move {
            mgr.emit_all_snapshots().await;
            loop {
                tokio::time::sleep(CALENDAR_REFRESH_INTERVAL).await;
                if mgr.is_enabled(ProviderName::Calendar) {
                    let env = mgr.snapshot_envelope(ProviderName::Calendar).await;
                    let _ = mgr.app.emit(PROVIDER_EVENT_CHANNEL, env);
                }
            }
        });
    }

    fn ensure_streams_started(self: &Arc<Self>, mode: ProviderMode) {
        let slot = match mode {
            ProviderMode::Native => &self.started_native_streams,
            ProviderMode::Mock => &self.started_mock_streams,
        };
        if let Ok(mut guard) = slot.write() {
            if *guard {
                return;
            }
            *guard = true;
        }

        let providers = match mode {
            ProviderMode::Native => self.native.clone(),
            ProviderMode::Mock => self.mock.clone(),
        };

        self.spawn_stream(mode, ProviderName::Media, providers.media.clone());
        self.spawn_power_stream(mode, providers.power.clone());
        self.spawn_system_stream(mode, providers.system.clone());
        self.spawn_notification_stream(mode, providers.notifications.clone());
        self.spawn_hud_stream(mode, providers.hud.clone());
    }

    fn spawn_stream(
        self: &Arc<Self>,
        stream_mode: ProviderMode,
        name: ProviderName,
        media: Arc<dyn crate::platform::MediaProvider>,
    ) {
        let (tx, mut rx) = mpsc::channel(16);
        let mgr = self.clone();
        tauri::async_runtime::spawn(async move {
            let _ = media.subscribe(tx).await;
            while let Some(state) = rx.recv().await {
                if mgr.active_mode() == stream_mode && mgr.is_enabled(name) {
                    mgr.emit_event(ProviderEvent::Media(state));
                }
            }
        });
    }

    fn spawn_power_stream(
        self: &Arc<Self>,
        stream_mode: ProviderMode,
        power: Arc<dyn crate::platform::PowerProvider>,
    ) {
        let (tx, mut rx) = mpsc::channel(8);
        let mgr = self.clone();
        tauri::async_runtime::spawn(async move {
            let _ = power.subscribe(tx).await;
            while let Some(state) = rx.recv().await {
                if mgr.active_mode() == stream_mode && mgr.is_enabled(ProviderName::Power) {
                    mgr.emit_event(ProviderEvent::Power(state));
                }
            }
        });
    }

    fn spawn_system_stream(
        self: &Arc<Self>,
        stream_mode: ProviderMode,
        system: Arc<dyn crate::platform::SystemProvider>,
    ) {
        let (tx, mut rx) = mpsc::channel(8);
        let mgr = self.clone();
        let app = self.app.clone();
        tauri::async_runtime::spawn(async move {
            let _ = system.subscribe(app, tx).await;
            while let Some(state) = rx.recv().await {
                if mgr.active_mode() == stream_mode && mgr.is_enabled(ProviderName::System) {
                    mgr.emit_event(ProviderEvent::System(state));
                }
            }
        });
    }

    fn spawn_notification_stream(
        self: &Arc<Self>,
        stream_mode: ProviderMode,
        notifs: Arc<dyn crate::platform::NotificationProvider>,
    ) {
        let (tx, mut rx) = mpsc::channel(8);
        let mgr = self.clone();
        tauri::async_runtime::spawn(async move {
            // Only subscribe lazily once user turns notifications on or OS marks unsupported.
            if matches!(
                notifs.permission_state().await,
                PermissionState::Unsupported | PermissionState::Granted
            ) {
                let _ = notifs.subscribe(tx).await;
                while let Some(state) = rx.recv().await {
                    if mgr.active_mode() == stream_mode
                        && (mgr.is_enabled(ProviderName::Notifications)
                            || matches!(state, ProviderState::Unsupported { .. }))
                    {
                        mgr.emit_event(ProviderEvent::Notifications(state));
                    }
                }
            }
        });
    }

    fn spawn_hud_stream(
        self: &Arc<Self>,
        stream_mode: ProviderMode,
        hud: Arc<dyn crate::platform::HudProvider>,
    ) {
        let (tx, mut rx) = mpsc::channel(8);
        let mgr = self.clone();
        tauri::async_runtime::spawn(async move {
            if matches!(
                hud.permission_state().await,
                PermissionState::Unsupported | PermissionState::Granted
            ) {
                let _ = hud.subscribe(tx).await;
                while let Some(state) = rx.recv().await {
                    if mgr.active_mode() == stream_mode
                        && (mgr.is_enabled(ProviderName::Hud)
                            || matches!(state, ProviderState::Unsupported { .. }))
                    {
                        mgr.emit_event(ProviderEvent::Hud(state));
                    }
                }
            }
        });
    }

    fn build_envelope(&self, event: ProviderEvent) -> ProviderEnvelope {
        ProviderEnvelope {
            event,
            seq: self.seq.fetch_add(1, Ordering::Relaxed),
            timestamp_ms: chrono::Utc::now().timestamp_millis(),
            mode: self.active_mode(),
        }
    }

    fn emit_event(&self, event: ProviderEvent) {
        let env = self.build_envelope(event);
        let _ = self.app.emit(PROVIDER_EVENT_CHANNEL, env);
    }

    pub async fn emit_all_snapshots(&self) {
        for name in [
            ProviderName::Media,
            ProviderName::Calendar,
            ProviderName::Power,
            ProviderName::Notifications,
            ProviderName::System,
            ProviderName::Hud,
        ] {
            let env = self.snapshot_envelope(name).await;
            let _ = self.app.emit(PROVIDER_EVENT_CHANNEL, env);
        }
    }

    pub async fn snapshot_envelope(&self, name: ProviderName) -> ProviderEnvelope {
        let providers = self.active_providers();
        let enabled = self.is_enabled(name);

        let event = match name {
            ProviderName::Media => {
                if !enabled {
                    ProviderEvent::Media(ProviderState::Disabled)
                } else {
                    ProviderEvent::Media(providers.media.snapshot().await)
                }
            }
            ProviderName::Calendar => {
                if !enabled {
                    ProviderEvent::Calendar(ProviderState::Disabled)
                } else {
                    let now = chrono::Utc::now().timestamp_millis();
                    let (days_behind, days_ahead) = self
                        .calendar_range_days
                        .read()
                        .map(|g| *g)
                        .unwrap_or((0, 3));
                    let start_ms = now - (days_behind.clamp(0, 7) * 86_400_000).max(3_600_000);
                    let end_ms = now + days_ahead.clamp(1, 30) * 86_400_000;
                    let urls = self
                        .ics_urls
                        .read()
                        .map(|g| g.clone())
                        .unwrap_or_default();
                    let state = providers.calendar.list_events(start_ms, end_ms, &urls).await;
                    ProviderEvent::Calendar(state)
                }
            }
            ProviderName::Power => {
                if !enabled {
                    ProviderEvent::Power(ProviderState::Disabled)
                } else {
                    ProviderEvent::Power(providers.power.snapshot().await)
                }
            }
            ProviderName::Notifications => {
                let perm = providers.notifications.permission_state().await;
                if perm == PermissionState::Unsupported {
                    ProviderEvent::Notifications(providers.notifications.snapshot().await)
                } else if !enabled {
                    ProviderEvent::Notifications(ProviderState::Disabled)
                } else {
                    ProviderEvent::Notifications(providers.notifications.snapshot().await)
                }
            }
            ProviderName::System => {
                if !enabled {
                    ProviderEvent::System(ProviderState::Disabled)
                } else {
                    ProviderEvent::System(providers.system.snapshot(&self.app).await)
                }
            }
            ProviderName::Hud => {
                let perm = providers.hud.permission_state().await;
                if perm == PermissionState::Unsupported {
                    ProviderEvent::Hud(providers.hud.snapshot().await)
                } else if !enabled {
                    ProviderEvent::Hud(ProviderState::Disabled)
                } else {
                    ProviderEvent::Hud(providers.hud.snapshot().await)
                }
            }
        };

        self.build_envelope(event)
    }

    pub async fn set_provider_enabled(&self, name: ProviderName, enabled: bool) -> Result<ProviderEnvelope, String> {
        let updated_map = {
            let mut guard = self
                .enabled
                .write()
                .map_err(|_| "enabled map poisoned".to_string())?;
            guard.insert(name, enabled);
            guard.clone()
        };
        settings::save_enabled_providers(&self.app, &updated_map)?;

        if enabled {
            let providers = self.active_providers();
            if name == ProviderName::Calendar
                && providers.calendar.permission_state().await == PermissionState::NotDetermined
            {
                let _ = providers.calendar.request_permission().await;
            } else if name == ProviderName::Notifications
                && providers.notifications.permission_state().await
                    == PermissionState::NotDetermined
            {
                let _ = providers.notifications.request_permission().await;
            } else if name == ProviderName::Hud
                && providers.hud.permission_state().await == PermissionState::NotDetermined
            {
                let _ = providers.hud.request_permission().await;
            }
        }

        let env = self.snapshot_envelope(name).await;
        let _ = self.app.emit(PROVIDER_EVENT_CHANNEL, &env);
        Ok(env)
    }

    pub async fn media_control(&self, cmd: MediaControlCommand) -> Result<(), String> {
        let providers = self.active_providers();
        providers.media.control(cmd).await?;
        let env = self.snapshot_envelope(ProviderName::Media).await;
        let _ = self.app.emit(PROVIDER_EVENT_CHANNEL, env);
        Ok(())
    }

    pub async fn describe_permissions(&self) -> Vec<PermissionDescriptor> {
        permissions::describe_permissions(&self.active_providers()).await
    }

    pub async fn request_permission(&self, kind: PermissionKind) -> PermissionState {
        let state = permissions::request_permission_for_kind(&self.active_providers(), kind).await;
        let provider = match kind {
            PermissionKind::Calendar => ProviderName::Calendar,
            PermissionKind::Notifications => ProviderName::Notifications,
            PermissionKind::Accessibility => ProviderName::Hud,
        };
        let env = self.snapshot_envelope(provider).await;
        let _ = self.app.emit(PROVIDER_EVENT_CHANNEL, env);
        state
    }

    pub fn open_permission_settings(&self, kind: PermissionKind) -> Result<(), String> {
        permissions::open_os_permission_settings(&*self.backend, kind)
    }

    pub fn ics_urls(&self) -> Vec<String> {
        self.ics_urls.read().map(|g| g.clone()).unwrap_or_default()
    }

    pub async fn add_ics_url(&self, url: String) -> Result<Vec<String>, String> {
        let trimmed = url.trim().to_string();
        if !(trimmed.starts_with("https://") || trimmed.starts_with("http://")) {
            return Err("ICS URL must start with https:// or http://".into());
        }
        let next = {
            let mut guard = self
                .ics_urls
                .write()
                .map_err(|_| "ics_urls lock poisoned".to_string())?;
            if !guard.contains(&trimmed) {
                guard.push(trimmed);
            }
            guard.clone()
        };
        settings::save_ics_urls(&self.app, &next)?;
        let env = self.snapshot_envelope(ProviderName::Calendar).await;
        let _ = self.app.emit(PROVIDER_EVENT_CHANNEL, env);
        Ok(next)
    }

    pub async fn remove_ics_url(&self, url: String) -> Result<Vec<String>, String> {
        let next = {
            let mut guard = self
                .ics_urls
                .write()
                .map_err(|_| "ics_urls lock poisoned".to_string())?;
            guard.retain(|u| u != &url);
            guard.clone()
        };
        settings::save_ics_urls(&self.app, &next)?;
        let env = self.snapshot_envelope(ProviderName::Calendar).await;
        let _ = self.app.emit(PROVIDER_EVENT_CHANNEL, env);
        Ok(next)
    }

    pub async fn set_calendar_range(&self, days_behind: i64, days_ahead: i64) -> Result<(), String> {
        let clamped = (days_behind.clamp(0, 7), days_ahead.clamp(1, 30));
        if let Ok(mut guard) = self.calendar_range_days.write() {
            *guard = clamped;
        }
        settings::save_calendar_range(&self.app, clamped.0, clamped.1)?;
        if self.is_enabled(ProviderName::Calendar) {
            let env = self.snapshot_envelope(ProviderName::Calendar).await;
            let _ = self.app.emit(PROVIDER_EVENT_CHANNEL, env);
        }
        Ok(())
    }

    pub async fn set_mode(self: &Arc<Self>, mode: ProviderMode) {
        if let Ok(mut guard) = self.mode.write() {
            *guard = mode;
        }
        self.ensure_streams_started(mode);
        self.emit_all_snapshots().await;
    }

    pub async fn dispatch_mock_action(&self, action: MockDriverAction) -> Result<(), String> {
        let cal_snap = self.mock_bundle.apply_action(action)?;
        if let Some(cal) = cal_snap {
            if self.active_mode() == ProviderMode::Mock && self.is_enabled(ProviderName::Calendar)
            {
                self.emit_event(ProviderEvent::Calendar(ProviderState::Ready { data: cal }));
            }
        }
        Ok(())
    }
}
