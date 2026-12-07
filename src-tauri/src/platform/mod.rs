use std::future::Future;
use std::path::{Path, PathBuf};
use std::pin::Pin;
use std::sync::Arc;

use tauri::{AppHandle, WebviewWindow};
use tokio::sync::mpsc;

use crate::provider_types::{
    CalendarInfo, CalendarSnapshot, HudSnapshot, MediaControlCommand, MediaSnapshot,
    NotificationSnapshot, PermissionKind, PermissionState, PowerSnapshot, ProviderState,
    SystemSnapshot,
};
use crate::types::{DisplayInfo, GlassCapabilities, GlassRegionConfig, LogicalPoint, LogicalRect};

#[cfg(target_os = "macos")]
mod macos;
pub mod mock;
#[cfg(target_os = "windows")]
mod windows;

pub type RepositionCallback = Arc<dyn Fn() + Send + Sync>;
pub type CursorWakeCallback = Arc<dyn Fn() + Send + Sync>;
pub type AccessibilityCallback = Arc<dyn Fn() + Send + Sync>;
pub type ProviderFuture<'a, T> = Pin<Box<dyn Future<Output = T> + Send + 'a>>;

/// Streams Now Playing metadata and executes transport controls.
pub trait MediaProvider: Send + Sync {
    fn snapshot(&self) -> ProviderFuture<'_, ProviderState<MediaSnapshot>>;
    fn control(&self, cmd: MediaControlCommand) -> ProviderFuture<'_, Result<(), String>>;
    fn subscribe(
        &self,
        tx: mpsc::Sender<ProviderState<MediaSnapshot>>,
    ) -> ProviderFuture<'_, Result<(), String>>;
}

/// Lists calendars and events in `[start_ms, end_ms]` normalized to `CalendarEvent`.
pub trait CalendarProvider: Send + Sync {
    fn list_calendars(&self) -> ProviderFuture<'_, ProviderState<Vec<CalendarInfo>>>;
    fn list_events(
        &self,
        start_ms: i64,
        end_ms: i64,
        ics_urls: &[String],
    ) -> ProviderFuture<'_, ProviderState<CalendarSnapshot>>;
    fn permission_state(&self) -> ProviderFuture<'_, PermissionState>;
    fn request_permission(&self) -> ProviderFuture<'_, PermissionState>;
}

/// Reports battery level, charging state, and AC plug-in transitions.
pub trait PowerProvider: Send + Sync {
    fn snapshot(&self) -> ProviderFuture<'_, ProviderState<PowerSnapshot>>;
    fn subscribe(
        &self,
        tx: mpsc::Sender<ProviderState<PowerSnapshot>>,
    ) -> ProviderFuture<'_, Result<(), String>>;
}

/// Windows-only UserNotificationListener provider (returns `Unsupported` on macOS).
pub trait NotificationProvider: Send + Sync {
    fn snapshot(&self) -> ProviderFuture<'_, ProviderState<NotificationSnapshot>>;
    fn permission_state(&self) -> ProviderFuture<'_, PermissionState>;
    fn request_permission(&self) -> ProviderFuture<'_, PermissionState>;
    fn subscribe(
        &self,
        tx: mpsc::Sender<ProviderState<NotificationSnapshot>>,
    ) -> ProviderFuture<'_, Result<(), String>>;
}

/// Tracks active display, display count, fullscreen-app status, and sleep/wake state.
pub trait SystemProvider: Send + Sync {
    fn snapshot(&self, app: &AppHandle) -> ProviderFuture<'_, ProviderState<SystemSnapshot>>;
    fn subscribe(
        &self,
        app: AppHandle,
        tx: mpsc::Sender<ProviderState<SystemSnapshot>>,
    ) -> ProviderFuture<'_, Result<(), String>>;
}

/// macOS-only Accessibility-gated Volume/Brightness HUD replacement stub (stretch goal).
pub trait HudProvider: Send + Sync {
    fn snapshot(&self) -> ProviderFuture<'_, ProviderState<HudSnapshot>>;
    fn permission_state(&self) -> ProviderFuture<'_, PermissionState>;
    fn request_permission(&self) -> ProviderFuture<'_, PermissionState>;
    fn subscribe(
        &self,
        tx: mpsc::Sender<ProviderState<HudSnapshot>>,
    ) -> ProviderFuture<'_, Result<(), String>>;
}

#[derive(Clone)]
pub struct PlatformProviders {
    pub media: Arc<dyn MediaProvider>,
    pub calendar: Arc<dyn CalendarProvider>,
    pub power: Arc<dyn PowerProvider>,
    pub notifications: Arc<dyn NotificationProvider>,
    pub system: Arc<dyn SystemProvider>,
    pub hud: Arc<dyn HudProvider>,
}

/// OS abstraction boundary. ALL macOS (`objc2`) and Windows (`windows`) APIs
/// live behind traits in `src-tauri/src/platform/{macos,windows,mock}.rs`.
pub trait PlatformBackend: Send + Sync {
    fn init_app_policy(&self) -> Result<(), String>;
    fn on_app_ready(&self, _app: &AppHandle) -> Result<(), String> {
        Ok(())
    }
    fn configure_island_window(&self, window: &WebviewWindow) -> Result<(), String>;
    fn reapply_styles_after_cursor_toggle(&self, window: &WebviewWindow) -> Result<(), String>;
    fn displays(&self, app: &AppHandle) -> Result<Vec<DisplayInfo>, String>;
    fn set_window_frame(&self, window: &WebviewWindow, bounds: LogicalRect) -> Result<(), String>;
    fn cursor_position(&self) -> Option<LogicalPoint>;
    fn start_event_watchers(
        &self,
        app: AppHandle,
        on_reposition: RepositionCallback,
        on_cursor_wake: CursorWakeCallback,
        on_accessibility_change: AccessibilityCallback,
    ) -> Result<(), String>;
    fn needs_coarse_cursor_wake(&self) -> bool;
    fn glass_capabilities(&self, app: &AppHandle) -> Result<GlassCapabilities, String>;
    fn set_glass_region(
        &self,
        window: &WebviewWindow,
        config: GlassRegionConfig,
    ) -> Result<(), String>;
    fn open_permission_settings(&self, kind: PermissionKind) -> Result<(), String>;
    fn camera_permission_state(&self) -> PermissionState {
        PermissionState::NotDetermined
    }
    fn request_camera_permission(&self) -> ProviderFuture<'_, PermissionState> {
        Box::pin(async move { PermissionState::NotDetermined })
    }
    fn open_camera_settings(&self) -> Result<(), String> {
        Err("Camera settings deep-links unsupported on this platform".into())
    }
    fn create_providers(&self, app: &AppHandle) -> PlatformProviders;
    fn set_keyboard_focus_allowed(
        &self,
        window: &WebviewWindow,
        allowed: bool,
    ) -> Result<(), String>;
    fn is_external_drag_near_top(&self, window_bounds: LogicalRect) -> bool;
    fn is_network_volume(&self, path: &Path) -> bool;
    fn file_thumbnail_or_icon_data_url(&self, path: &Path) -> Option<String>;
    fn start_native_file_drag(
        &self,
        window: &WebviewWindow,
        paths: &[PathBuf],
    ) -> Result<(), String>;
    fn reveal_in_file_manager(&self, path: &Path) -> Result<(), String>;
    fn open_with_app(&self, app_target: &str, paths: &[PathBuf]) -> Result<(), String>;
}

/// Constructs the active OS platform backend.
pub fn create_backend() -> Arc<dyn PlatformBackend> {
    #[cfg(target_os = "macos")]
    {
        Arc::new(macos::MacosBackend::new())
    }
    #[cfg(target_os = "windows")]
    {
        Arc::new(windows::WindowsBackend::new())
    }
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        Arc::new(UnsupportedBackend)
    }
}

#[cfg(not(any(target_os = "macos", target_os = "windows")))]
struct UnsupportedBackend;

#[cfg(not(any(target_os = "macos", target_os = "windows")))]
impl PlatformBackend for UnsupportedBackend {
    fn init_app_policy(&self) -> Result<(), String> {
        Ok(())
    }

    fn configure_island_window(&self, _window: &WebviewWindow) -> Result<(), String> {
        Ok(())
    }

    fn reapply_styles_after_cursor_toggle(&self, _window: &WebviewWindow) -> Result<(), String> {
        Ok(())
    }

    fn displays(&self, _app: &AppHandle) -> Result<Vec<DisplayInfo>, String> {
        Ok(Vec::new())
    }

    fn set_window_frame(
        &self,
        _window: &WebviewWindow,
        _bounds: LogicalRect,
    ) -> Result<(), String> {
        Ok(())
    }

    fn cursor_position(&self) -> Option<LogicalPoint> {
        None
    }

    fn start_event_watchers(
        &self,
        _app: AppHandle,
        _on_reposition: RepositionCallback,
        _on_cursor_wake: CursorWakeCallback,
        _on_accessibility_change: AccessibilityCallback,
    ) -> Result<(), String> {
        Ok(())
    }

    fn needs_coarse_cursor_wake(&self) -> bool {
        false
    }

    fn glass_capabilities(&self, _app: &AppHandle) -> Result<GlassCapabilities, String> {
        Ok(GlassCapabilities {
            native: false,
            tier: crate::types::GlassTier::C,
            os: "unsupported".into(),
            reduce_transparency: false,
            increase_contrast: false,
            reduce_motion: false,
        })
    }

    fn set_glass_region(
        &self,
        _window: &WebviewWindow,
        _config: GlassRegionConfig,
    ) -> Result<(), String> {
        Ok(())
    }

    fn open_permission_settings(&self, _kind: PermissionKind) -> Result<(), String> {
        Err("OS settings deep-links unsupported on this platform".into())
    }

    fn create_providers(&self, _app: &AppHandle) -> PlatformProviders {
        mock::create_mock_providers().0
    }

    fn set_keyboard_focus_allowed(
        &self,
        _window: &WebviewWindow,
        _allowed: bool,
    ) -> Result<(), String> {
        Ok(())
    }

    fn is_external_drag_near_top(&self, _window_bounds: LogicalRect) -> bool {
        false
    }

    fn is_network_volume(&self, _path: &Path) -> bool {
        false
    }

    fn file_thumbnail_or_icon_data_url(&self, _path: &Path) -> Option<String> {
        None
    }

    fn start_native_file_drag(
        &self,
        _window: &WebviewWindow,
        _paths: &[PathBuf],
    ) -> Result<(), String> {
        Err("Native file drag unsupported on this platform".into())
    }

    fn reveal_in_file_manager(&self, _path: &Path) -> Result<(), String> {
        Err("Reveal in file manager unsupported on this platform".into())
    }

    fn open_with_app(&self, _app_target: &str, _paths: &[PathBuf]) -> Result<(), String> {
        Err("Open with app unsupported on this platform".into())
    }
}
