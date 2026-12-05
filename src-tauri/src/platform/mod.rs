use std::sync::Arc;

use tauri::{AppHandle, WebviewWindow};

use crate::types::{DisplayInfo, GlassCapabilities, GlassRegionConfig, LogicalPoint, LogicalRect};

#[cfg(target_os = "macos")]
mod macos;
#[cfg(target_os = "windows")]
mod windows;

pub type RepositionCallback = Arc<dyn Fn() + Send + Sync>;
pub type CursorWakeCallback = Arc<dyn Fn() + Send + Sync>;
pub type AccessibilityCallback = Arc<dyn Fn() + Send + Sync>;

/// OS abstraction boundary. ALL macOS (`objc2`) and Windows (`windows`) APIs
/// live behind this trait in `src-tauri/src/platform/{macos,windows}.rs`.
pub trait PlatformBackend: Send + Sync {
    /// Applies application-level visibility/activation policy (e.g., macOS Accessory policy).
    fn init_app_policy(&self) -> Result<(), String>;

    /// Configures the fixed-size island native window: non-activating, transparent,
    /// always-on-top, no shadow, hidden from Dock / Cmd-Tab / taskbar / Alt-Tab,
    /// and visible across Spaces/fullscreen on macOS.
    fn configure_island_window(&self, window: &WebviewWindow) -> Result<(), String>;

    /// Re-applies OS extended window styles after `set_ignore_cursor_events` toggles
    /// (required on Windows where toggling cursor transparency rewrites `GWL_EXSTYLE`).
    fn reapply_styles_after_cursor_toggle(&self, window: &WebviewWindow) -> Result<(), String>;

    /// Enumerates connected displays in top-left global logical coordinates.
    fn displays(&self, app: &AppHandle) -> Result<Vec<DisplayInfo>, String>;

    /// Positions the fixed-size island window at `bounds` (top-left global logical coordinates).
    fn set_window_frame(&self, window: &WebviewWindow, bounds: LogicalRect) -> Result<(), String>;

    /// Reads the current global cursor position in top-left logical coordinates.
    fn cursor_position(&self) -> Option<LogicalPoint>;

    /// Starts OS listeners for display changes, resolution/DPI changes, sleep/wake,
    /// accessibility display option changes, and (where supported) event-driven cursor wakeups.
    fn start_event_watchers(
        &self,
        app: AppHandle,
        on_reposition: RepositionCallback,
        on_cursor_wake: CursorWakeCallback,
        on_accessibility_change: AccessibilityCallback,
    ) -> Result<(), String>;

    /// Returns true if the platform requires coarse background polling to detect
    /// cursor entry into the window bounds while click-through is enabled.
    fn needs_coarse_cursor_wake(&self) -> bool;

    /// Reports OS liquid glass tier (`A` | `B` | `C`), native support, and accessibility flags.
    fn glass_capabilities(&self, app: &AppHandle) -> Result<GlassCapabilities, String>;

    /// Updates or hides the native glass backdrop region behind the webview.
    fn set_glass_region(
        &self,
        window: &WebviewWindow,
        config: GlassRegionConfig,
    ) -> Result<(), String>;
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
}
