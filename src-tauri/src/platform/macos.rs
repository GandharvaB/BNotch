use std::ffi::c_void;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::ptr::NonNull;
use std::sync::atomic::{AtomicI64, AtomicU64, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::Duration;

use base64::engine::general_purpose::STANDARD as BASE64_STANDARD;
use base64::Engine;
use block2::RcBlock;
use core_foundation::array::CFArray;
use core_foundation::base::{CFRelease, CFTypeRef, TCFType};
use core_foundation::boolean::CFBoolean;
use core_foundation::dictionary::CFDictionary;
use core_foundation::number::CFNumber;
use core_foundation::string::CFString;
use objc2::rc::Retained;
use objc2::runtime::{AnyClass, AnyObject, Bool, ClassBuilder, ProtocolObject, Sel};
use objc2::{msg_send, sel, AnyThread, ClassType, MainThreadMarker};
use objc2_app_kit::{
    NSApplication, NSApplicationActivationPolicy,
    NSApplicationDidChangeScreenParametersNotification, NSBitmapImageFileType, NSBitmapImageRep,
    NSColor, NSDragOperation, NSDraggingContext, NSDraggingItem, NSDraggingSource, NSEvent,
    NSEventMask, NSMainMenuWindowLevel, NSPasteboard, NSPasteboardNameDrag, NSPasteboardWriting,
    NSRunningApplication, NSScreen, NSView, NSWindow, NSWindowCollectionBehavior,
    NSWindowOrderingMode, NSWorkspace, NSWorkspaceAccessibilityDisplayOptionsDidChangeNotification,
    NSWorkspaceActiveSpaceDidChangeNotification, NSWorkspaceDidActivateApplicationNotification,
    NSWorkspaceDidWakeNotification,
};
use objc2_event_kit::{EKAuthorizationStatus, EKEntityType, EKEventStore};
use objc2_foundation::{
    NSArray, NSData, NSDate, NSDictionary, NSError, NSNotification, NSNotificationCenter, NSNumber,
    NSObject, NSPoint, NSProcessInfo, NSRect, NSSize, NSString, NSURLVolumeIsLocalKey, NSURL,
};
use tauri::{AppHandle, Manager, WebviewWindow};
use tokio::io::{AsyncBufReadExt, BufReader};
use tokio::sync::mpsc;

use crate::artwork::ArtworkPaletteCache;
use crate::ics;
use crate::platform::{
    AccessibilityCallback, CalendarProvider, CursorWakeCallback, HudProvider, MediaProvider,
    NotificationProvider, PlatformBackend, PlatformProviders, PowerProvider, ProviderFuture,
    RepositionCallback, SystemProvider,
};
use crate::provider_types::{
    CalendarEvent, CalendarInfo, CalendarSnapshot, HudKind, HudSnapshot, MediaControlCommand,
    MediaSnapshot, NotificationSnapshot, PermissionKind, PermissionState, PowerSnapshot,
    ProviderState, SystemSnapshot,
};
use crate::types::{
    DisplayInfo, GlassCapabilities, GlassRegionConfig, GlassTier, LogicalPoint, LogicalRect,
};

const OS_CALL_TIMEOUT: Duration = Duration::from_secs(2);
const APPLESCRIPT_POLL_INTERVAL: Duration = Duration::from_millis(1200);
const POWER_POLL_INTERVAL: Duration = Duration::from_secs(5);
const SYSTEM_POLL_INTERVAL: Duration = Duration::from_millis(1500);

#[link(name = "IOKit", kind = "framework")]
extern "C" {
    fn IOPSCopyPowerSourcesInfo() -> CFTypeRef;
    fn IOPSCopyPowerSourcesList(blob: CFTypeRef) -> CFTypeRef;
    fn IOPSGetPowerSourceDescription(blob: CFTypeRef, ps: *const c_void) -> CFTypeRef;
}

#[link(name = "ApplicationServices", kind = "framework")]
extern "C" {
    fn AXIsProcessTrusted() -> bool;
    fn AXIsProcessTrustedWithOptions(options: CFTypeRef) -> bool;
}

#[link(name = "AVFoundation", kind = "framework")]
extern "C" {}

#[allow(dead_code)]
struct SendObserver(Retained<AnyObject>);
// AppKit notification/monitor tokens are held only for process lifetime retention.
unsafe impl Send for SendObserver {}
unsafe impl Sync for SendObserver {}

struct SendGlassView(Retained<NSView>);
// Accessed exclusively inside main-thread closures.
unsafe impl Send for SendGlassView {}
unsafe impl Sync for SendGlassView {}

pub struct MacosBackend {
    /// Kept alive for the lifetime of the app so NSNotificationCenter & NSEvent monitors stay registered.
    observers: Mutex<Vec<SendObserver>>,
    /// Lazily attached `NSGlassEffectView` subview positioned behind `WKWebView` on macOS 26+.
    glass_view: Arc<Mutex<Option<SendGlassView>>>,
    /// Cached primary screen height (in logical points) for thread-safe Cocoa Y-flip.
    primary_height_bits: AtomicU64,
    /// Last `NSPasteboardNameDrag.changeCount` observed while no mouse button was pressed.
    idle_drag_change_count: AtomicI64,
}

impl MacosBackend {
    pub fn new() -> Self {
        Self {
            observers: Mutex::new(Vec::new()),
            glass_view: Arc::new(Mutex::new(None)),
            primary_height_bits: AtomicU64::new(0.0_f64.to_bits()),
            idle_drag_change_count: AtomicI64::new(-1),
        }
    }

    fn cache_primary_height(&self, height: f64) {
        self.primary_height_bits
            .store(height.to_bits(), Ordering::Relaxed);
    }

    fn cached_primary_height(&self) -> Option<f64> {
        let val = f64::from_bits(self.primary_height_bits.load(Ordering::Relaxed));
        if val > 0.0 {
            Some(val)
        } else {
            None
        }
    }
}

/// Converts a Cocoa global rect (bottom-left origin relative to primary screen bottom-left)
/// into top-left global logical coordinates.
fn cocoa_rect_to_top_left(rect: NSRect, primary_height: f64) -> LogicalRect {
    LogicalRect::new(
        rect.origin.x,
        primary_height - (rect.origin.y + rect.size.height),
        rect.size.width,
        rect.size.height,
    )
}

/// Converts a top-left global logical rect into Cocoa coordinates.
fn top_left_rect_to_cocoa(rect: LogicalRect, primary_height: f64) -> NSRect {
    NSRect::new(
        NSPoint::new(rect.x, primary_height - (rect.y + rect.height)),
        NSSize::new(rect.width, rect.height),
    )
}

fn cocoa_point_to_top_left(point: NSPoint, primary_height: f64) -> LogicalPoint {
    LogicalPoint {
        x: point.x,
        y: primary_height - point.y,
    }
}

fn primary_screen_height(mtm: MainThreadMarker) -> Option<f64> {
    let screens = NSScreen::screens(mtm);
    screens.firstObject().map(|s| s.frame().size.height)
}

fn query_screens_on_main_thread(mtm: MainThreadMarker) -> (Vec<DisplayInfo>, Option<f64>) {
    let screens = NSScreen::screens(mtm);
    let Some(primary_height) = primary_screen_height(mtm) else {
        return (Vec::new(), None);
    };

    let count = screens.count();
    let mut out = Vec::with_capacity(count);

    for idx in 0..count {
        let screen = screens.objectAtIndex(idx);
        let frame = screen.frame();
        let bounds = cocoa_rect_to_top_left(frame, primary_height);
        let scale_factor = screen.backingScaleFactor();
        let insets = screen.safeAreaInsets();
        let aux_left = screen.auxiliaryTopLeftArea();
        let aux_right = screen.auxiliaryTopRightArea();

        let aux_top_left = if aux_left.size.width > 0.0 && aux_left.size.height > 0.0 {
            Some(cocoa_rect_to_top_left(aux_left, primary_height))
        } else {
            None
        };
        let aux_top_right = if aux_right.size.width > 0.0 && aux_right.size.height > 0.0 {
            Some(cocoa_rect_to_top_left(aux_right, primary_height))
        } else {
            None
        };

        let id = unsafe {
            let desc = screen.deviceDescription();
            let key = NSString::from_str("NSScreenNumber");
            let num: Option<Retained<AnyObject>> = msg_send![&*desc, objectForKey: &*key];
            match num {
                Some(n) => {
                    let val: u32 = msg_send![&*n, unsignedIntValue];
                    format!("macos-screen-{val}")
                }
                None => format!("macos-screen-{idx}"),
            }
        };

        out.push(DisplayInfo {
            id,
            is_primary: idx == 0,
            bounds,
            scale_factor,
            safe_area_top: insets.top,
            aux_top_left,
            aux_top_right,
        });
    }

    (out, Some(primary_height))
}

fn query_glass_capabilities_on_main_thread() -> GlassCapabilities {
    let version = NSProcessInfo::processInfo().operatingSystemVersion();
    let is_macos_26_plus = version.majorVersion >= 26;
    let has_glass_class = AnyClass::get(c"NSGlassEffectView").is_some();

    let workspace = NSWorkspace::sharedWorkspace();
    let reduce_transparency = workspace.accessibilityDisplayShouldReduceTransparency();
    let increase_contrast = workspace.accessibilityDisplayShouldIncreaseContrast();
    let reduce_motion = workspace.accessibilityDisplayShouldReduceMotion();

    let native = is_macos_26_plus && has_glass_class && !reduce_transparency;
    let tier = if native { GlassTier::A } else { GlassTier::C };

    GlassCapabilities {
        native,
        tier,
        os: format!(
            "macOS {}.{}.{}",
            version.majorVersion, version.minorVersion, version.patchVersion
        ),
        reduce_transparency,
        increase_contrast,
        reduce_motion,
    }
}

fn ensure_or_update_glass_view(
    ns_window_ptr: *mut c_void,
    glass_slot: &Mutex<Option<SendGlassView>>,
    config: GlassRegionConfig,
) -> Result<(), String> {
    let ptr = NonNull::new(ns_window_ptr.cast::<NSWindow>())
        .ok_or_else(|| "null NSWindow pointer".to_string())?;

    let caps = query_glass_capabilities_on_main_thread();
    let mut guard = glass_slot
        .lock()
        .map_err(|_| "glass_view mutex poisoned".to_string())?;

    let should_show = caps.native && config.enabled && config.bounds.is_some();
    if !should_show {
        if let Some(existing) = guard.as_ref() {
            existing.0.setHidden(true);
        }
        return Ok(());
    }

    let bounds = config
        .bounds
        .unwrap_or(LogicalRect::new(0.0, 0.0, 0.0, 0.0));
    if bounds.width <= 0.0 || bounds.height <= 0.0 {
        if let Some(existing) = guard.as_ref() {
            existing.0.setHidden(true);
        }
        return Ok(());
    }

    unsafe {
        let ns_window = ptr.as_ref();
        let Some(content_view) = ns_window.contentView() else {
            return Ok(());
        };

        if guard.is_none() {
            let Some(glass_cls) = AnyClass::get(c"NSGlassEffectView") else {
                return Ok(());
            };
            let raw_alloc: *mut AnyObject = msg_send![glass_cls, alloc];
            let init_frame = NSRect::new(NSPoint::new(0.0, 0.0), NSSize::new(1.0, 1.0));
            let raw_view: *mut NSView = msg_send![raw_alloc, initWithFrame: init_frame];
            if let Some(retained_view) = Retained::from_raw(raw_view) {
                retained_view.setWantsLayer(true);
                let webview = content_view.subviews().firstObject();
                content_view.addSubview_positioned_relativeTo(
                    &retained_view,
                    NSWindowOrderingMode::Below,
                    webview.as_deref(),
                );
                *guard = Some(SendGlassView(retained_view));
            }
        }

        if let Some(glass) = guard.as_ref() {
            let parent_flipped = content_view.isFlipped();
            let frame = if parent_flipped {
                NSRect::new(
                    NSPoint::new(bounds.x, bounds.y),
                    NSSize::new(bounds.width, bounds.height),
                )
            } else {
                let parent_h = content_view.frame().size.height;
                NSRect::new(
                    NSPoint::new(bounds.x, parent_h - (bounds.y + bounds.height)),
                    NSSize::new(bounds.width, bounds.height),
                )
            };

            glass.0.setFrame(frame);
            glass.0.setHidden(false);

            let has_corner: Bool = msg_send![&*glass.0, respondsToSelector: sel!(setCornerRadius:)];
            if has_corner.as_bool() {
                let radius: f64 = config.corner_radius.max(0.0);
                let _: () = msg_send![&*glass.0, setCornerRadius: radius];
            }

            let has_tint: Bool = msg_send![&*glass.0, respondsToSelector: sel!(setTintColor:)];
            if has_tint.as_bool() {
                let tint = if config.is_dark {
                    NSColor::colorWithSRGBRed_green_blue_alpha(0.05, 0.06, 0.09, 0.24)
                } else {
                    NSColor::colorWithSRGBRed_green_blue_alpha(0.95, 0.97, 1.0, 0.28)
                };
                let _: () = msg_send![&*glass.0, setTintColor: Some(&*tint)];
            }
        }
    }

    Ok(())
}

fn enable_wk_media_devices(wk_ptr: *mut c_void) {
    let Some(ptr) = NonNull::new(wk_ptr.cast::<AnyObject>()) else {
        return;
    };
    unsafe {
        let wk_webview = ptr.as_ref();
        let cfg: Option<Retained<AnyObject>> = msg_send![wk_webview, configuration];
        let Some(cfg) = cfg else {
            return;
        };
        let prefs: Option<Retained<AnyObject>> = msg_send![&*cfg, preferences];
        let Some(prefs) = prefs else {
            return;
        };
        let can_get: Bool = msg_send![&*prefs, respondsToSelector: sel!(_mediaDevicesEnabled)];
        let can_set: Bool = msg_send![&*prefs, respondsToSelector: sel!(_setMediaDevicesEnabled:)];
        if !can_get.as_bool() || !can_set.as_bool() {
            return;
        }
        let already: Bool = msg_send![&*prefs, _mediaDevicesEnabled];
        if !already.as_bool() {
            let _: () = msg_send![&*prefs, _setMediaDevicesEnabled: Bool::YES];
            // Changing WKPreferences takes effect on the next navigation/reload.
            let _: *mut AnyObject = msg_send![wk_webview, reload];
        }
    }
}

fn macos_camera_auth_status() -> PermissionState {
    let Some(cls) = AnyClass::get(c"AVCaptureDevice") else {
        return PermissionState::Unsupported;
    };
    let media_type = NSString::from_str("vide");
    let raw_status: isize =
        unsafe { msg_send![cls, authorizationStatusForMediaType: &*media_type] };
    match raw_status {
        0 => PermissionState::NotDetermined,
        1 => PermissionState::Restricted,
        2 => PermissionState::Denied,
        3 => PermissionState::Granted,
        _ => PermissionState::NotDetermined,
    }
}

fn configure_ns_window(win: &WebviewWindow, ns_window_ptr: *mut c_void) -> Result<(), String> {
    let ptr = NonNull::new(ns_window_ptr.cast::<NSWindow>())
        .ok_or_else(|| "null NSWindow pointer".to_string())?;

    let _ = win.set_focusable(false);

    unsafe {
        let ns_window = ptr.as_ref();

        ns_window.setOpaque(false);
        ns_window.setBackgroundColor(Some(&NSColor::clearColor()));
        ns_window.setHasShadow(false);
        ns_window.setHidesOnDeactivate(false);
        ns_window.setCanHide(false);

        ns_window.setLevel(NSMainMenuWindowLevel + 3);
        ns_window.setCollectionBehavior(
            NSWindowCollectionBehavior::CanJoinAllSpaces
                | NSWindowCollectionBehavior::FullScreenAuxiliary
                | NSWindowCollectionBehavior::Stationary
                | NSWindowCollectionBehavior::IgnoresCycle
                | NSWindowCollectionBehavior::Auxiliary,
        );

        let content_view = ns_window.contentView();
        if let Some(view) = content_view {
            let _: () = msg_send![&*view, setWantsLayer: true];
        }
        ns_window.orderFrontRegardless();
    }

    Ok(())
}

impl PlatformBackend for MacosBackend {
    fn init_app_policy(&self) -> Result<(), String> {
        let mtm = MainThreadMarker::new()
            .ok_or_else(|| "init_app_policy must run on the main thread".to_string())?;
        let app = NSApplication::sharedApplication(mtm);
        app.setActivationPolicy(NSApplicationActivationPolicy::Accessory);
        let pasteboard = unsafe { NSPasteboard::pasteboardWithName(NSPasteboardNameDrag) };
        self.idle_drag_change_count
            .store(pasteboard.changeCount() as i64, Ordering::Relaxed);
        Ok(())
    }

    fn on_app_ready(&self, app: &AppHandle) -> Result<(), String> {
        let _ = self.init_app_policy();
        for (label, win) in app.webview_windows() {
            if label == "island" || label.starts_with("island-display-") {
                let _ = self.configure_island_window(&win);
            }
        }
        Ok(())
    }

    fn configure_island_window(&self, window: &WebviewWindow) -> Result<(), String> {
        let _ = window.with_webview(|platform_webview| {
            enable_wk_media_devices(platform_webview.inner());
        });

        let win = window.clone();
        let (tx, rx) = std::sync::mpsc::channel();
        window
            .run_on_main_thread(move || {
                let res = win
                    .ns_window()
                    .map_err(|e| format!("failed to get ns_window: {e}"))
                    .and_then(|ptr| configure_ns_window(&win, ptr));
                let _ = tx.send(res);
            })
            .map_err(|e| format!("run_on_main_thread failed: {e}"))?;

        rx.recv()
            .map_err(|e| format!("main thread reply dropped: {e}"))?
    }

    fn reapply_styles_after_cursor_toggle(&self, _window: &WebviewWindow) -> Result<(), String> {
        Ok(())
    }

    fn displays(&self, app: &AppHandle) -> Result<Vec<DisplayInfo>, String> {
        if let Some(mtm) = MainThreadMarker::new() {
            let (displays, height) = query_screens_on_main_thread(mtm);
            if let Some(h) = height {
                self.cache_primary_height(h);
            }
            return Ok(displays);
        }

        let (tx, rx) = std::sync::mpsc::channel();
        app.run_on_main_thread(move || {
            let res = MainThreadMarker::new()
                .map(query_screens_on_main_thread)
                .ok_or_else(|| "expected main thread inside run_on_main_thread".to_string());
            let _ = tx.send(res);
        })
        .map_err(|e| format!("run_on_main_thread failed: {e}"))?;

        let (displays, height) = rx
            .recv()
            .map_err(|e| format!("main thread reply dropped: {e}"))??;
        if let Some(h) = height {
            self.cache_primary_height(h);
        }
        Ok(displays)
    }

    fn set_window_frame(&self, window: &WebviewWindow, bounds: LogicalRect) -> Result<(), String> {
        let win = window.clone();
        let (tx, rx) = std::sync::mpsc::channel();
        window
            .run_on_main_thread(move || {
                let res: Result<f64, String> = (|| {
                    let mtm = MainThreadMarker::new()
                        .ok_or_else(|| "set_window_frame not on main thread".to_string())?;
                    let primary_height = primary_screen_height(mtm)
                        .ok_or_else(|| "no screens available".to_string())?;
                    let ns_window_ptr = win
                        .ns_window()
                        .map_err(|e| format!("failed to get ns_window: {e}"))?;
                    let ptr = NonNull::new(ns_window_ptr.cast::<NSWindow>())
                        .ok_or_else(|| "null NSWindow pointer".to_string())?;
                    let cocoa_rect = top_left_rect_to_cocoa(bounds, primary_height);
                    unsafe {
                        let nsw = ptr.as_ref();
                        nsw.setFrame_display(cocoa_rect, true);
                        nsw.orderFrontRegardless();
                    }
                    Ok(primary_height)
                })();
                let _ = tx.send(res);
            })
            .map_err(|e| format!("run_on_main_thread failed: {e}"))?;

        let primary_height = rx
            .recv()
            .map_err(|e| format!("main thread reply dropped: {e}"))??;
        self.cache_primary_height(primary_height);
        Ok(())
    }

    fn cursor_position(&self) -> Option<LogicalPoint> {
        let primary_height = self
            .cached_primary_height()
            .or_else(|| MainThreadMarker::new().and_then(primary_screen_height))?;
        let loc = NSEvent::mouseLocation();
        Some(cocoa_point_to_top_left(loc, primary_height))
    }

    fn start_event_watchers(
        &self,
        app: AppHandle,
        on_reposition: RepositionCallback,
        on_cursor_wake: CursorWakeCallback,
        on_accessibility_change: AccessibilityCallback,
    ) -> Result<(), String> {
        let (tx, rx) = std::sync::mpsc::channel();
        let observers_ptr = Arc::new(Mutex::new(Vec::<SendObserver>::new()));
        let observers_clone = observers_ptr.clone();

        app.run_on_main_thread(move || {
            let res = (|| -> Result<(), String> {
                let mut list = observers_clone
                    .lock()
                    .map_err(|_| "observer lock poisoned".to_string())?;

                let default_center = NSNotificationCenter::defaultCenter();
                let repo_cb_1 = on_reposition.clone();
                let screen_block = RcBlock::new(move |_notif: NonNull<NSNotification>| {
                    repo_cb_1();
                });
                let screen_obs = unsafe {
                    default_center.addObserverForName_object_queue_usingBlock(
                        Some(NSApplicationDidChangeScreenParametersNotification),
                        None,
                        None,
                        &screen_block,
                    )
                };
                list.push(SendObserver(screen_obs.into()));

                let ws_center = NSWorkspace::sharedWorkspace().notificationCenter();
                let repo_cb_2 = on_reposition;
                let wake_block = RcBlock::new(move |_notif: NonNull<NSNotification>| {
                    repo_cb_2();
                });
                let wake_obs = unsafe {
                    ws_center.addObserverForName_object_queue_usingBlock(
                        Some(NSWorkspaceDidWakeNotification),
                        None,
                        None,
                        &wake_block,
                    )
                };
                list.push(SendObserver(wake_obs.into()));

                let a11y_block = RcBlock::new(move |_notif: NonNull<NSNotification>| {
                    on_accessibility_change();
                });
                let a11y_obs = unsafe {
                    ws_center.addObserverForName_object_queue_usingBlock(
                        Some(NSWorkspaceAccessibilityDisplayOptionsDidChangeNotification),
                        None,
                        None,
                        &a11y_block,
                    )
                };
                list.push(SendObserver(a11y_obs.into()));

                let mask = NSEventMask::MouseMoved
                    | NSEventMask::LeftMouseDragged
                    | NSEventMask::RightMouseDragged;
                let wake_cb = on_cursor_wake;
                let mouse_block = RcBlock::new(move |_event: NonNull<NSEvent>| {
                    wake_cb();
                });
                if let Some(monitor) =
                    NSEvent::addGlobalMonitorForEventsMatchingMask_handler(mask, &mouse_block)
                {
                    list.push(SendObserver(monitor));
                }

                Ok(())
            })();
            let _ = tx.send(res);
        })
        .map_err(|e| format!("failed to schedule macOS observers on main thread: {e}"))?;

        rx.recv()
            .map_err(|e| format!("macOS observer setup reply dropped: {e}"))??;

        let mut local_guard = self
            .observers
            .lock()
            .map_err(|_| "observers mutex poisoned".to_string())?;
        let mut created = observers_ptr
            .lock()
            .map_err(|_| "created observers mutex poisoned".to_string())?;
        local_guard.append(&mut *created);
        Ok(())
    }

    fn needs_coarse_cursor_wake(&self) -> bool {
        false
    }

    fn glass_capabilities(&self, app: &AppHandle) -> Result<GlassCapabilities, String> {
        if MainThreadMarker::new().is_some() {
            return Ok(query_glass_capabilities_on_main_thread());
        }

        let (tx, rx) = std::sync::mpsc::channel();
        app.run_on_main_thread(move || {
            let _ = tx.send(query_glass_capabilities_on_main_thread());
        })
        .map_err(|e| format!("run_on_main_thread failed: {e}"))?;

        rx.recv()
            .map_err(|e| format!("main thread reply dropped: {e}"))
    }

    fn set_glass_region(
        &self,
        window: &WebviewWindow,
        config: GlassRegionConfig,
    ) -> Result<(), String> {
        let win = window.clone();
        let slot = self.glass_view.clone();
        window
            .run_on_main_thread(move || {
                if let Ok(ptr) = win.ns_window() {
                    let _ = ensure_or_update_glass_view(ptr, &slot, config);
                }
            })
            .map_err(|e| format!("run_on_main_thread failed: {e}"))?;
        Ok(())
    }

    fn open_permission_settings(&self, kind: PermissionKind) -> Result<(), String> {
        let target = match kind {
            PermissionKind::Calendar => {
                "x-apple.systempreferences:com.apple.preference.security?Privacy_Calendars"
            }
            PermissionKind::Accessibility => {
                "x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility"
            }
            PermissionKind::Notifications => {
                return Err("Notifications permission is Windows-only".into());
            }
        };

        std::process::Command::new("/usr/bin/open")
            .arg(target)
            .spawn()
            .map_err(|e| format!("failed to open System Settings: {e}"))?;
        Ok(())
    }

    fn camera_permission_state(&self) -> PermissionState {
        macos_camera_auth_status()
    }

    fn request_camera_permission(&self) -> ProviderFuture<'_, PermissionState> {
        Box::pin(async move {
            let current = macos_camera_auth_status();
            if current != PermissionState::NotDetermined {
                return current;
            }

            let Some(cls) = AnyClass::get(c"AVCaptureDevice") else {
                return PermissionState::Unsupported;
            };

            let (tx, rx) = tokio::sync::oneshot::channel::<bool>();
            let tx_slot = Arc::new(Mutex::new(Some(tx)));
            std::thread::spawn(move || unsafe {
                let media_type = NSString::from_str("vide");
                let tx_clone = tx_slot.clone();
                let block = RcBlock::new(move |granted: Bool| {
                    if let Ok(mut guard) = tx_clone.lock() {
                        if let Some(sender) = guard.take() {
                            let _ = sender.send(granted.as_bool());
                        }
                    }
                });
                let ptr = (&*block as *const block2::DynBlock<dyn Fn(Bool)>).cast_mut();
                let _: () =
                    msg_send![cls, requestAccessForMediaType: &*media_type, completionHandler: ptr];
            });

            let granted = tokio::time::timeout(Duration::from_secs(45), rx)
                .await
                .ok()
                .and_then(|r| r.ok())
                .unwrap_or(false);
            if granted {
                PermissionState::Granted
            } else {
                macos_camera_auth_status()
            }
        })
    }

    fn open_camera_settings(&self) -> Result<(), String> {
        std::process::Command::new("/usr/bin/open")
            .arg("x-apple.systempreferences:com.apple.preference.security?Privacy_Camera")
            .spawn()
            .map_err(|e| format!("failed to open Camera privacy settings: {e}"))?;
        Ok(())
    }

    fn create_providers(&self, app: &AppHandle) -> PlatformProviders {
        let adapter_paths = resolve_mediaremote_adapter_paths(app);
        let artwork_cache = Arc::new(ArtworkPaletteCache::default());
        PlatformProviders {
            media: Arc::new(MacosMediaProvider {
                adapter_paths,
                artwork_cache,
            }),
            calendar: Arc::new(MacosCalendarProvider),
            power: Arc::new(MacosPowerProvider),
            notifications: Arc::new(MacosNotificationProvider),
            system: Arc::new(MacosSystemProvider),
            hud: Arc::new(MacosHudProvider),
        }
    }

    fn set_keyboard_focus_allowed(
        &self,
        window: &WebviewWindow,
        allowed: bool,
    ) -> Result<(), String> {
        let _ = window.set_focusable(allowed);
        let win = window.clone();
        window
            .run_on_main_thread(move || {
                if let Ok(ns_ptr) = win.ns_window() {
                    if let Some(ptr) = NonNull::new(ns_ptr.cast::<NSWindow>()) {
                        unsafe {
                            let ns_window = ptr.as_ref();
                            if allowed {
                                ns_window.makeKeyWindow();
                                ns_window.orderFrontRegardless();
                            } else {
                                let _ = ns_window.makeFirstResponder(None);
                            }
                        }
                    }
                }
            })
            .map_err(|e| format!("run_on_main_thread failed: {e}"))?;
        Ok(())
    }

    fn is_external_drag_near_top(&self, window_bounds: LogicalRect) -> bool {
        let pasteboard = unsafe { NSPasteboard::pasteboardWithName(NSPasteboardNameDrag) };
        let change_count = pasteboard.changeCount() as i64;
        let buttons = NSEvent::pressedMouseButtons();
        if (buttons & 1) == 0 {
            self.idle_drag_change_count
                .store(change_count, Ordering::Relaxed);
            return false;
        }
        // Only treat the press as an active OS drag if the drag pasteboard changed
        // since the mouse was last idle (stale items persist in NSPasteboardNameDrag).
        let idle_count = self.idle_drag_change_count.load(Ordering::Relaxed);
        if idle_count < 0 || change_count == idle_count {
            return false;
        }
        let Some(cursor) = self.cursor_position() else {
            return false;
        };
        if !window_bounds.contains(cursor) || cursor.y > window_bounds.y + 150.0 {
            return false;
        }
        pasteboard
            .pasteboardItems()
            .is_some_and(|items| !items.is_empty())
    }

    fn is_network_volume(&self, path: &Path) -> bool {
        let path_str = path.to_string_lossy();
        let ns_path = NSString::from_str(&path_str);
        let url = NSURL::fileURLWithPath(&ns_path);
        let mut out_val: Option<Retained<AnyObject>> = None;
        let ok = unsafe {
            url.getResourceValue_forKey_error(&mut out_val, NSURLVolumeIsLocalKey)
                .is_ok()
        };
        if ok {
            if let Some(obj) = out_val {
                if let Ok(num) = obj.downcast::<NSNumber>() {
                    return !num.boolValue();
                }
            }
        }
        path_str.starts_with("/Network/")
    }

    fn file_thumbnail_or_icon_data_url(&self, path: &Path) -> Option<String> {
        let path_str = path.to_string_lossy();
        let ns_path = NSString::from_str(&path_str);
        let icon = NSWorkspace::sharedWorkspace().iconForFile(&ns_path);
        icon.setSize(NSSize::new(48.0, 48.0));
        let tiff: Retained<NSData> = icon.TIFFRepresentation()?;
        let rep = NSBitmapImageRep::imageRepWithData(&tiff)?;
        let empty_props: Retained<NSDictionary<NSString, AnyObject>> = NSDictionary::new();
        let png = unsafe {
            rep.representationUsingType_properties(NSBitmapImageFileType::PNG, &empty_props)
        }?;
        let bytes = png.to_vec();
        Some(format!(
            "data:image/png;base64,{}",
            BASE64_STANDARD.encode(&bytes)
        ))
    }

    fn start_native_file_drag(
        &self,
        window: &WebviewWindow,
        paths: &[PathBuf],
    ) -> Result<(), String> {
        if paths.is_empty() {
            return Err("no file paths specified for drag".into());
        }
        let owned_paths: Vec<String> = paths
            .iter()
            .map(|p| p.to_string_lossy().to_string())
            .collect();
        let win = window.clone();
        let (tx, rx) = std::sync::mpsc::channel();
        window
            .run_on_main_thread(move || {
                let res = start_macos_drag_on_main(&win, &owned_paths);
                let _ = tx.send(res);
            })
            .map_err(|e| format!("failed scheduling native drag on main thread: {e}"))?;
        rx.recv()
            .map_err(|e| format!("native drag reply dropped: {e}"))?
    }

    fn reveal_in_file_manager(&self, path: &Path) -> Result<(), String> {
        std::process::Command::new("/usr/bin/open")
            .arg("-R")
            .arg(path)
            .spawn()
            .map_err(|e| format!("failed to reveal file in Finder: {e}"))?;
        Ok(())
    }

    fn open_with_app(&self, app_target: &str, paths: &[PathBuf]) -> Result<(), String> {
        let mut cmd = std::process::Command::new("/usr/bin/open");
        cmd.arg("-a").arg(app_target);
        for p in paths {
            cmd.arg(p);
        }
        cmd.spawn()
            .map_err(|e| format!("failed to open files with {app_target}: {e}"))?;
        Ok(())
    }
}

fn ensure_drag_source_class() -> &'static AnyClass {
    static CLASS: OnceLock<&'static AnyClass> = OnceLock::new();
    CLASS.get_or_init(|| {
        let name = c"BNotchDragSource";
        if let Some(existing) = AnyClass::get(name) {
            return existing;
        }
        let mut builder =
            ClassBuilder::new(name, NSObject::class()).expect("failed to build BNotchDragSource");
        extern "C" fn mask(
            _this: NonNull<AnyObject>,
            _cmd: Sel,
            _session: NonNull<AnyObject>,
            _context: NSDraggingContext,
        ) -> NSDragOperation {
            NSDragOperation::Copy | NSDragOperation::Move | NSDragOperation::Generic
        }
        let imp: extern "C" fn(
            NonNull<AnyObject>,
            Sel,
            NonNull<AnyObject>,
            NSDraggingContext,
        ) -> NSDragOperation = mask;
        unsafe {
            builder.add_method(
                sel!(draggingSession:sourceOperationMaskForDraggingContext:),
                imp,
            );
        }
        builder.register()
    })
}

fn start_macos_drag_on_main(window: &WebviewWindow, paths: &[String]) -> Result<(), String> {
    let mtm = MainThreadMarker::new()
        .ok_or_else(|| "start_native_file_drag must run on main thread".to_string())?;
    let ns_ptr = window
        .ns_window()
        .map_err(|e| format!("failed to acquire NSWindow: {e}"))?;
    let ptr = NonNull::new(ns_ptr.cast::<NSWindow>()).ok_or_else(|| "null NSWindow".to_string())?;
    let ns_window = unsafe { ptr.as_ref() };
    let content_view = ns_window
        .contentView()
        .ok_or_else(|| "window has no contentView".to_string())?;
    let event = NSApplication::sharedApplication(mtm)
        .currentEvent()
        .ok_or_else(|| "no active pointer event for drag session".to_string())?;

    let mut dragging_items: Vec<Retained<NSDraggingItem>> = Vec::with_capacity(paths.len());
    for (idx, raw) in paths.iter().enumerate() {
        let ns_path = NSString::from_str(raw);
        let url = NSURL::fileURLWithPath(&ns_path);
        let writer = ProtocolObject::<dyn NSPasteboardWriting>::from_ref(&*url);
        let item = NSDraggingItem::initWithPasteboardWriter(NSDraggingItem::alloc(), writer);
        let icon = NSWorkspace::sharedWorkspace().iconForFile(&ns_path);
        icon.setSize(NSSize::new(40.0, 40.0));
        let frame = NSRect::new(
            NSPoint::new((idx as f64) * 6.0, 0.0),
            NSSize::new(40.0, 40.0),
        );
        unsafe {
            let icon_obj: &AnyObject = &icon;
            item.setDraggingFrame_contents(frame, Some(icon_obj));
        }
        dragging_items.push(item);
    }

    let item_refs: Vec<&NSDraggingItem> = dragging_items.iter().map(|i| &**i).collect();
    let ns_items = NSArray::from_slice(&item_refs);

    let source_cls = ensure_drag_source_class();
    let source_obj: Retained<AnyObject> = unsafe { msg_send![source_cls, new] };
    let source_proto =
        unsafe { &*(Retained::as_ptr(&source_obj) as *const ProtocolObject<dyn NSDraggingSource>) };
    let _session =
        content_view.beginDraggingSessionWithItems_event_source(&ns_items, &event, source_proto);
    Ok(())
}

#[derive(Clone)]
struct AdapterPaths {
    script: PathBuf,
    framework: PathBuf,
}

fn resolve_mediaremote_adapter_paths(app: &AppHandle) -> Option<AdapterPaths> {
    let mut candidates = Vec::new();
    if let Ok(res_dir) = app.path().resource_dir() {
        candidates.push(res_dir.join("mediaremote-adapter"));
    }
    candidates.push(Path::new(env!("CARGO_MANIFEST_DIR")).join("resources/mediaremote-adapter"));

    for dir in candidates {
        let script = dir.join("mediaremote-adapter.pl");
        let framework = dir.join("MediaRemoteAdapter.framework");
        if script.exists() && framework.exists() {
            return Some(AdapterPaths { script, framework });
        }
    }
    None
}

struct MacosMediaProvider {
    adapter_paths: Option<AdapterPaths>,
    artwork_cache: Arc<ArtworkPaletteCache>,
}

impl MacosMediaProvider {
    async fn query_adapter_once(
        &self,
        paths: &AdapterPaths,
    ) -> Result<Option<MediaSnapshot>, String> {
        let output = tokio::time::timeout(
            OS_CALL_TIMEOUT,
            tokio::process::Command::new("/usr/bin/perl")
                .arg(&paths.script)
                .arg(&paths.framework)
                .arg("get")
                .output(),
        )
        .await
        .map_err(|_| "mediaremote-adapter get timed out".to_string())?
        .map_err(|e| format!("failed to spawn /usr/bin/perl: {e}"))?;

        if !output.status.success() {
            return Err("mediaremote-adapter exited non-zero".into());
        }

        let stdout = String::from_utf8_lossy(&output.stdout);
        let trimmed = stdout.trim();
        if trimmed.is_empty() || trimmed == "null" {
            return Ok(None);
        }

        let val: serde_json::Value =
            serde_json::from_str(trimmed).map_err(|e| format!("invalid adapter JSON: {e}"))?;
        Ok(parse_mediaremote_json(&val, &self.artwork_cache))
    }

    async fn query_applescript_once(&self) -> Result<Option<MediaSnapshot>, String> {
        let running = detect_running_media_app();
        let Some(app_kind) = running else {
            return Ok(None);
        };

        let script = match app_kind {
            RunningMediaApp::Spotify => {
                r#"tell application "Spotify"
                    if it is running then
                        set pState to (player state as text)
                        set tName to name of current track
                        set tArtist to artist of current track
                        set tAlbum to album of current track
                        set tDur to (duration of current track) / 1000
                        set tPos to player position
                        return pState & "||" & tName & "||" & tArtist & "||" & tAlbum & "||" & tDur & "||" & tPos
                    end if
                end tell"#
            }
            RunningMediaApp::Music => {
                r#"tell application "Music"
                    if it is running then
                        set pState to (player state as text)
                        set tName to name of current track
                        set tArtist to artist of current track
                        set tAlbum to album of current track
                        set tDur to duration of current track
                        set tPos to player position
                        return pState & "||" & tName & "||" & tArtist & "||" & tAlbum & "||" & tDur & "||" & tPos
                    end if
                end tell"#
            }
        };

        let out = tokio::time::timeout(
            Duration::from_millis(1500),
            tokio::process::Command::new("/usr/bin/osascript")
                .arg("-e")
                .arg(script)
                .output(),
        )
        .await
        .map_err(|_| "osascript media poll timed out".to_string())?
        .map_err(|e| format!("osascript failed: {e}"))?;

        if !out.status.success() {
            return Ok(None);
        }

        let text = String::from_utf8_lossy(&out.stdout).trim().to_string();
        let parts: Vec<&str> = text.split("||").collect();
        if parts.len() < 6 {
            return Ok(None);
        }

        let title = parts[1].to_string();
        let artist = parts[2].to_string();
        let album = parts[3].to_string();
        let duration_sec = parts[4].parse::<f64>().unwrap_or(0.0);
        let position_sec = parts[5].parse::<f64>().unwrap_or(0.0);
        let is_playing = parts[0].eq_ignore_ascii_case("playing");
        let source_app = match app_kind {
            RunningMediaApp::Spotify => "Spotify".to_string(),
            RunningMediaApp::Music => "Music".to_string(),
        };

        Ok(Some(MediaSnapshot {
            track_id: format!("{source_app}:{artist}:{title}"),
            title,
            artist,
            album,
            artwork_data_url: None,
            dominant_color: None,
            accent_color: None,
            duration_sec,
            position_sec,
            is_playing,
            source_app,
            can_play_pause: true,
            can_next: true,
            can_previous: true,
            can_seek: true,
        }))
    }
}

#[derive(Clone, Copy)]
enum RunningMediaApp {
    Spotify,
    Music,
}

fn detect_running_media_app() -> Option<RunningMediaApp> {
    let spotify_id = NSString::from_str("com.spotify.client");
    if !NSRunningApplication::runningApplicationsWithBundleIdentifier(&spotify_id).is_empty() {
        return Some(RunningMediaApp::Spotify);
    }
    let music_id = NSString::from_str("com.apple.Music");
    if !NSRunningApplication::runningApplicationsWithBundleIdentifier(&music_id).is_empty() {
        return Some(RunningMediaApp::Music);
    }
    None
}

fn parse_mediaremote_json(
    raw: &serde_json::Value,
    cache: &ArtworkPaletteCache,
) -> Option<MediaSnapshot> {
    let payload = raw.get("payload").unwrap_or(raw);
    if payload.is_null() {
        return None;
    }

    let title = payload
        .get("title")
        .and_then(|v| v.as_str())
        .unwrap_or_default()
        .to_string();
    let artist = payload
        .get("artist")
        .and_then(|v| v.as_str())
        .unwrap_or_default()
        .to_string();
    if title.is_empty() && artist.is_empty() {
        return None;
    }

    let album = payload
        .get("album")
        .and_then(|v| v.as_str())
        .unwrap_or_default()
        .to_string();
    let duration_sec = payload
        .get("duration")
        .and_then(|v| v.as_f64())
        .unwrap_or(0.0);
    let position_sec = payload
        .get("elapsedTime")
        .and_then(|v| v.as_f64())
        .unwrap_or(0.0);
    let is_playing = payload
        .get("playing")
        .and_then(|v| v.as_bool())
        .unwrap_or(false);
    let source_app = payload
        .get("bundleIdentifier")
        .and_then(|v| v.as_str())
        .unwrap_or("macOS Media")
        .to_string();
    let track_id = format!("{source_app}:{artist}:{title}:{album}");

    let mime = payload
        .get("artworkMimeType")
        .and_then(|v| v.as_str())
        .unwrap_or("image/jpeg");
    let artwork_b64 = payload.get("artworkData").and_then(|v| v.as_str());

    let (artwork_data_url, dominant_color, accent_color) = match artwork_b64 {
        Some(b64) if !b64.is_empty() => {
            let palette = if let Some(cached) = cache.get_cached(&track_id) {
                Some(cached)
            } else if let Ok(bytes) = BASE64_STANDARD.decode(b64) {
                cache.get_or_extract(&track_id, &bytes).ok()
            } else {
                None
            };
            (
                Some(format!("data:{mime};base64,{b64}")),
                palette.as_ref().map(|p| p.dominant.clone()),
                palette.as_ref().map(|p| p.accent.clone()),
            )
        }
        _ => (None, None, None),
    };

    Some(MediaSnapshot {
        track_id,
        title,
        artist,
        album,
        artwork_data_url,
        dominant_color,
        accent_color,
        duration_sec,
        position_sec,
        is_playing,
        source_app,
        can_play_pause: true,
        can_next: true,
        can_previous: true,
        can_seek: duration_sec > 0.0,
    })
}

fn empty_media_snapshot() -> MediaSnapshot {
    MediaSnapshot {
        track_id: String::new(),
        title: String::new(),
        artist: String::new(),
        album: String::new(),
        artwork_data_url: None,
        dominant_color: None,
        accent_color: None,
        duration_sec: 0.0,
        position_sec: 0.0,
        is_playing: false,
        source_app: String::new(),
        can_play_pause: false,
        can_next: false,
        can_previous: false,
        can_seek: false,
    }
}

impl MediaProvider for MacosMediaProvider {
    fn snapshot(&self) -> ProviderFuture<'_, ProviderState<MediaSnapshot>> {
        Box::pin(async move {
            if let Some(paths) = &self.adapter_paths {
                if let Ok(maybe_snap) = self.query_adapter_once(paths).await {
                    return ProviderState::Ready {
                        data: maybe_snap.unwrap_or_else(empty_media_snapshot),
                    };
                }
            }

            match self.query_applescript_once().await {
                Ok(Some(snap)) => ProviderState::Ready { data: snap },
                Ok(None) if self.adapter_paths.is_none() => ProviderState::Unavailable {
                    reason: "MediaRemoteAdapter.framework is not built; start Music or Spotify for AppleScript fallback".into(),
                    fix_hint: "Run scripts/setup-mediaremote-adapter.sh to enable system & browser media on macOS 15.4+".into(),
                    permission: None,
                },
                Ok(None) => ProviderState::Ready {
                    data: empty_media_snapshot(),
                },
                Err(err) => ProviderState::Unavailable {
                    reason: err,
                    fix_hint: "Allow Automation permission for Music/Spotify or install MediaRemoteAdapter".into(),
                    permission: None,
                },
            }
        })
    }

    fn control(&self, cmd: MediaControlCommand) -> ProviderFuture<'_, Result<(), String>> {
        Box::pin(async move {
            if let Some(paths) = &self.adapter_paths {
                let mut command = tokio::process::Command::new("/usr/bin/perl");
                command.arg(&paths.script).arg(&paths.framework);
                match cmd {
                    MediaControlCommand::Play => {
                        command.args(["send", "play"]);
                    }
                    MediaControlCommand::Pause => {
                        command.args(["send", "pause"]);
                    }
                    MediaControlCommand::Next => {
                        command.args(["send", "nextTrack"]);
                    }
                    MediaControlCommand::Previous => {
                        command.args(["send", "previousTrack"]);
                    }
                    MediaControlCommand::Seek { position_sec } => {
                        command.args(["seek", &format!("{position_sec:.2}")]);
                    }
                }
                let out = tokio::time::timeout(OS_CALL_TIMEOUT, command.output())
                    .await
                    .map_err(|_| "media control timed out".to_string())?
                    .map_err(|e| format!("failed to run adapter control: {e}"))?;
                if out.status.success() {
                    return Ok(());
                }
            }

            let Some(app) = detect_running_media_app() else {
                return Err("No active Music or Spotify player detected".into());
            };
            let app_name = match app {
                RunningMediaApp::Spotify => "Spotify",
                RunningMediaApp::Music => "Music",
            };
            let action = match cmd {
                MediaControlCommand::Play => format!(r#"tell application "{app_name}" to play"#),
                MediaControlCommand::Pause => format!(r#"tell application "{app_name}" to pause"#),
                MediaControlCommand::Next => {
                    format!(r#"tell application "{app_name}" to next track"#)
                }
                MediaControlCommand::Previous => {
                    format!(r#"tell application "{app_name}" to previous track"#)
                }
                MediaControlCommand::Seek { position_sec } => {
                    format!(
                        r#"tell application "{app_name}" to set player position to {position_sec:.2}"#
                    )
                }
            };

            let out = tokio::time::timeout(
                OS_CALL_TIMEOUT,
                tokio::process::Command::new("/usr/bin/osascript")
                    .arg("-e")
                    .arg(action)
                    .output(),
            )
            .await
            .map_err(|_| "osascript media control timed out".to_string())?
            .map_err(|e| format!("osascript control failed: {e}"))?;

            if out.status.success() {
                Ok(())
            } else {
                Err(String::from_utf8_lossy(&out.stderr).trim().to_string())
            }
        })
    }

    fn subscribe(
        &self,
        tx: mpsc::Sender<ProviderState<MediaSnapshot>>,
    ) -> ProviderFuture<'_, Result<(), String>> {
        let adapter_paths = self.adapter_paths.clone();
        let cache = self.artwork_cache.clone();

        Box::pin(async move {
            tokio::spawn(async move {
                // 1. Primary path: stream JSON lines from mediaremote-adapter via /usr/bin/perl
                if let Some(paths) = &adapter_paths {
                    if let Ok(mut child) = tokio::process::Command::new("/usr/bin/perl")
                        .arg(&paths.script)
                        .arg(&paths.framework)
                        .arg("stream")
                        .stdout(Stdio::piped())
                        .stderr(Stdio::null())
                        .kill_on_drop(true)
                        .spawn()
                    {
                        if let Some(stdout) = child.stdout.take() {
                            let mut lines = BufReader::new(stdout).lines();
                            while let Ok(Some(line)) = lines.next_line().await {
                                let trimmed = line.trim();
                                if trimmed.is_empty() {
                                    continue;
                                }
                                if let Ok(val) = serde_json::from_str::<serde_json::Value>(trimmed)
                                {
                                    let snap = parse_mediaremote_json(&val, &cache)
                                        .unwrap_or_else(empty_media_snapshot);
                                    if tx.send(ProviderState::Ready { data: snap }).await.is_err() {
                                        return;
                                    }
                                }
                            }
                        }
                    }
                }

                // 2. Fallback path: bounded AppleScript polling (>= 500 ms) for Music & Spotify
                let fallback_provider = MacosMediaProvider {
                    adapter_paths,
                    artwork_cache: cache,
                };
                let mut last_state: Option<ProviderState<MediaSnapshot>> = None;
                loop {
                    let next = fallback_provider.snapshot().await;
                    if last_state.as_ref() != Some(&next) {
                        if tx.send(next.clone()).await.is_err() {
                            return;
                        }
                        last_state = Some(next);
                    }
                    tokio::time::sleep(APPLESCRIPT_POLL_INTERVAL).await;
                }
            });
            Ok(())
        })
    }
}

struct MacosCalendarProvider;

fn map_ek_auth_status(status: EKAuthorizationStatus) -> PermissionState {
    if status == EKAuthorizationStatus::FullAccess {
        PermissionState::Granted
    } else if status == EKAuthorizationStatus::Denied {
        PermissionState::Denied
    } else if status == EKAuthorizationStatus::Restricted {
        PermissionState::Restricted
    } else if status == EKAuthorizationStatus::WriteOnly {
        PermissionState::Denied
    } else {
        PermissionState::NotDetermined
    }
}

impl CalendarProvider for MacosCalendarProvider {
    fn list_calendars(&self) -> ProviderFuture<'_, ProviderState<Vec<CalendarInfo>>> {
        Box::pin(async move {
            let status = self.permission_state().await;
            if status != PermissionState::Granted {
                return ProviderState::Unavailable {
                    reason: "Calendar access not granted".into(),
                    fix_hint: "Enable Calendar access in System Settings -> Privacy & Security -> Calendars".into(),
                    permission: Some(PermissionKind::Calendar),
                };
            }

            let res = tokio::time::timeout(
                OS_CALL_TIMEOUT,
                tokio::task::spawn_blocking(|| unsafe {
                    let store = EKEventStore::new();
                    let cals = store.calendarsForEntityType(EKEntityType::Event);
                    let mut out = Vec::with_capacity(cals.count());
                    for idx in 0..cals.count() {
                        let cal = cals.objectAtIndex(idx);
                        out.push(CalendarInfo {
                            id: cal.calendarIdentifier().to_string(),
                            title: cal.title().to_string(),
                            color: None,
                            source: "eventkit".into(),
                        });
                    }
                    out
                }),
            )
            .await;

            match res {
                Ok(Ok(cals)) => ProviderState::Ready { data: cals },
                _ => ProviderState::Unavailable {
                    reason: "Timed out querying macOS EventKit calendars".into(),
                    fix_hint: "Check Calendar permissions in System Settings".into(),
                    permission: Some(PermissionKind::Calendar),
                },
            }
        })
    }

    fn list_events(
        &self,
        start_ms: i64,
        end_ms: i64,
        ics_urls: &[String],
    ) -> ProviderFuture<'_, ProviderState<CalendarSnapshot>> {
        let urls = ics_urls.to_vec();
        Box::pin(async move {
            let status = self.permission_state().await;
            let now_ms = chrono::Utc::now().timestamp_millis();

            let mut calendars = Vec::new();
            let mut events = Vec::new();

            if status == PermissionState::Granted {
                let res = tokio::time::timeout(
                    OS_CALL_TIMEOUT,
                    tokio::task::spawn_blocking(move || unsafe {
                        let store = EKEventStore::new();
                        let ek_cals = store.calendarsForEntityType(EKEntityType::Event);
                        let mut cals = Vec::with_capacity(ek_cals.count());
                        for idx in 0..ek_cals.count() {
                            let cal = ek_cals.objectAtIndex(idx);
                            cals.push(CalendarInfo {
                                id: cal.calendarIdentifier().to_string(),
                                title: cal.title().to_string(),
                                color: None,
                                source: "eventkit".into(),
                            });
                        }

                        let start_date =
                            NSDate::dateWithTimeIntervalSince1970(start_ms as f64 / 1000.0);
                        let end_date =
                            NSDate::dateWithTimeIntervalSince1970(end_ms as f64 / 1000.0);
                        let predicate = store.predicateForEventsWithStartDate_endDate_calendars(
                            &start_date,
                            &end_date,
                            None,
                        );
                        let ek_events = store.eventsMatchingPredicate(&predicate);
                        let mut out_events = Vec::with_capacity(ek_events.count());
                        for idx in 0..ek_events.count() {
                            let ev = ek_events.objectAtIndex(idx);
                            let s_ms =
                                (ev.startDate().timeIntervalSince1970() * 1000.0).round() as i64;
                            let e_ms =
                                (ev.endDate().timeIntervalSince1970() * 1000.0).round() as i64;
                            let cal = ev.calendar();
                            let cal_id = cal
                                .as_ref()
                                .map(|c| c.calendarIdentifier().to_string())
                                .unwrap_or_else(|| "eventkit".into());
                            let cal_name = cal
                                .as_ref()
                                .map(|c| c.title().to_string())
                                .unwrap_or_else(|| "Calendar".into());
                            let is_live = now_ms >= s_ms && now_ms < e_ms;
                            let delta = s_ms - now_ms;
                            let starts_soon = delta > 0 && delta <= 15 * 60 * 1000;

                            out_events.push(CalendarEvent {
                                id: ev
                                    .eventIdentifier()
                                    .map(|s| s.to_string())
                                    .unwrap_or_else(|| format!("ek-{idx}-{s_ms}")),
                                calendar_id: cal_id,
                                calendar_name: cal_name,
                                title: ev.title().to_string(),
                                start_ms: s_ms,
                                end_ms: e_ms,
                                all_day: ev.isAllDay(),
                                location: ev.location().map(|s| s.to_string()),
                                url: ev
                                    .URL()
                                    .and_then(|u| u.absoluteString().map(|s| s.to_string())),
                                color: None,
                                is_live,
                                starts_soon,
                            });
                        }
                        (cals, out_events)
                    }),
                )
                .await;

                if let Ok(Ok((ek_cals, ek_evts))) = res {
                    calendars.extend(ek_cals);
                    events.extend(ek_evts);
                }
            }

            // Merge optional user-added ICS URLs
            for (idx, url) in urls.iter().enumerate() {
                if let Ok(body) = ics::fetch_ics_url(url).await {
                    let cal_id = format!("ics-{idx}");
                    let (info, mut ics_evts) =
                        ics::parse_ics_events(&cal_id, "ICS Feed", &body, start_ms, end_ms, now_ms);
                    calendars.push(info);
                    events.append(&mut ics_evts);
                }
            }

            if status != PermissionState::Granted && urls.is_empty() {
                return ProviderState::Unavailable {
                    reason: "Calendar permission is not granted".into(),
                    fix_hint: "Grant Calendar access or add an ICS URL in Calendar settings".into(),
                    permission: Some(PermissionKind::Calendar),
                };
            }

            events.sort_by_key(|e| e.start_ms);
            ProviderState::Ready {
                data: CalendarSnapshot { calendars, events },
            }
        })
    }

    fn permission_state(&self) -> ProviderFuture<'_, PermissionState> {
        Box::pin(async move {
            let status =
                unsafe { EKEventStore::authorizationStatusForEntityType(EKEntityType::Event) };
            map_ek_auth_status(status)
        })
    }

    fn request_permission(&self) -> ProviderFuture<'_, PermissionState> {
        Box::pin(async move {
            let current = self.permission_state().await;
            if current == PermissionState::Granted {
                return PermissionState::Granted;
            }

            let (tx, rx) = tokio::sync::oneshot::channel::<bool>();
            let tx_slot = Arc::new(Mutex::new(Some(tx)));

            std::thread::spawn(move || unsafe {
                let store = EKEventStore::new();
                let tx_clone = tx_slot.clone();
                let block = RcBlock::new(move |granted: Bool, _err: *mut NSError| {
                    if let Ok(mut guard) = tx_clone.lock() {
                        if let Some(sender) = guard.take() {
                            let _ = sender.send(granted.as_bool());
                        }
                    }
                });
                let ptr =
                    (&*block as *const block2::DynBlock<dyn Fn(Bool, *mut NSError)>).cast_mut();
                store.requestFullAccessToEventsWithCompletion(ptr);
            });

            let granted = tokio::time::timeout(Duration::from_secs(30), rx)
                .await
                .ok()
                .and_then(|r| r.ok())
                .unwrap_or(false);

            if granted {
                PermissionState::Granted
            } else {
                self.permission_state().await
            }
        })
    }
}

struct MacosPowerProvider;

fn read_macos_power_sync() -> Result<PowerSnapshot, String> {
    unsafe {
        let info_ref = IOPSCopyPowerSourcesInfo();
        if info_ref.is_null() {
            return Err("IOPSCopyPowerSourcesInfo returned null".into());
        }

        let list_ref = IOPSCopyPowerSourcesList(info_ref);
        if list_ref.is_null() {
            CFRelease(info_ref);
            return Err("IOPSCopyPowerSourcesList returned null".into());
        }

        let array: CFArray = CFArray::wrap_under_create_rule(list_ref.cast());
        let mut snap = PowerSnapshot {
            has_battery: false,
            battery_percent: None,
            is_charging: false,
            on_ac_power: true,
            time_remaining_min: None,
        };

        for elem in array.iter() {
            let desc_ref = IOPSGetPowerSourceDescription(info_ref, *elem);
            if desc_ref.is_null() {
                continue;
            }
            let dict: CFDictionary = CFDictionary::wrap_under_get_rule(desc_ref.cast());
            let cur = cf_dict_i32(&dict, "Current Capacity");
            let max = cf_dict_i32(&dict, "Max Capacity").unwrap_or(100).max(1);
            let charging = cf_dict_bool(&dict, "Is Charging").unwrap_or(false);
            let power_state = cf_dict_string(&dict, "Power Source State");
            let time_to_empty = cf_dict_i32(&dict, "Time to Empty");

            if let Some(c) = cur {
                snap.has_battery = true;
                snap.battery_percent = Some((c as f32 / max as f32) * 100.0);
            }
            snap.is_charging = charging;
            snap.on_ac_power = power_state.as_deref() == Some("AC Power");
            if let Some(mins) = time_to_empty.filter(|&m| m >= 0) {
                snap.time_remaining_min = Some(mins as u32);
            }
            break;
        }

        CFRelease(info_ref);
        Ok(snap)
    }
}

unsafe fn cf_dict_i32(dict: &CFDictionary, key: &str) -> Option<i32> {
    let cf_key = CFString::new(key);
    let ptr = dict.find(cf_key.as_CFTypeRef())?;
    let num = CFNumber::wrap_under_get_rule((*ptr).cast());
    num.to_i32()
}

unsafe fn cf_dict_bool(dict: &CFDictionary, key: &str) -> Option<bool> {
    let cf_key = CFString::new(key);
    let ptr = dict.find(cf_key.as_CFTypeRef())?;
    let b = CFBoolean::wrap_under_get_rule((*ptr).cast());
    Some(b.into())
}

unsafe fn cf_dict_string(dict: &CFDictionary, key: &str) -> Option<String> {
    let cf_key = CFString::new(key);
    let ptr = dict.find(cf_key.as_CFTypeRef())?;
    let s = CFString::wrap_under_get_rule((*ptr).cast());
    Some(s.to_string())
}

impl PowerProvider for MacosPowerProvider {
    fn snapshot(&self) -> ProviderFuture<'_, ProviderState<PowerSnapshot>> {
        Box::pin(async move {
            match tokio::task::spawn_blocking(read_macos_power_sync).await {
                Ok(Ok(data)) => ProviderState::Ready { data },
                Ok(Err(err)) => ProviderState::Unavailable {
                    reason: err,
                    fix_hint: "IOKit power source information unavailable on this device".into(),
                    permission: None,
                },
                Err(err) => ProviderState::Unavailable {
                    reason: format!("power task failed: {err}"),
                    fix_hint: "Retry".into(),
                    permission: None,
                },
            }
        })
    }

    fn subscribe(
        &self,
        tx: mpsc::Sender<ProviderState<PowerSnapshot>>,
    ) -> ProviderFuture<'_, Result<(), String>> {
        Box::pin(async move {
            tokio::spawn(async move {
                let mut last: Option<ProviderState<PowerSnapshot>> = None;
                loop {
                    let next = MacosPowerProvider.snapshot().await;
                    if last.as_ref() != Some(&next) {
                        if tx.send(next.clone()).await.is_err() {
                            return;
                        }
                        last = Some(next);
                    }
                    tokio::time::sleep(POWER_POLL_INTERVAL).await;
                }
            });
            Ok(())
        })
    }
}

struct MacosNotificationProvider;

impl NotificationProvider for MacosNotificationProvider {
    fn snapshot(&self) -> ProviderFuture<'_, ProviderState<NotificationSnapshot>> {
        Box::pin(async move {
            ProviderState::Unsupported {
                reason: "Notifications provider is Windows-only; hidden on macOS".into(),
            }
        })
    }

    fn permission_state(&self) -> ProviderFuture<'_, PermissionState> {
        Box::pin(async move { PermissionState::Unsupported })
    }

    fn request_permission(&self) -> ProviderFuture<'_, PermissionState> {
        Box::pin(async move { PermissionState::Unsupported })
    }

    fn subscribe(
        &self,
        tx: mpsc::Sender<ProviderState<NotificationSnapshot>>,
    ) -> ProviderFuture<'_, Result<(), String>> {
        Box::pin(async move {
            let _ = tx.send(self.snapshot().await).await;
            Ok(())
        })
    }
}

struct MacosSystemProvider;

fn query_macos_system_sync(app: &AppHandle) -> Result<SystemSnapshot, String> {
    let (tx, rx) = std::sync::mpsc::channel();
    app.run_on_main_thread(move || {
        let res = (|| -> Result<SystemSnapshot, String> {
            let mtm = MainThreadMarker::new().ok_or_else(|| "expected main thread".to_string())?;
            let screens = NSScreen::screens(mtm);
            let display_count = screens.count() as u32;
            let active_display_id = NSScreen::mainScreen(mtm)
                .map(|_| "macos-active".to_string())
                .unwrap_or_else(|| "macos-primary".to_string());

            let ws = NSWorkspace::sharedWorkspace();
            let frontmost = ws
                .frontmostApplication()
                .and_then(|a| a.localizedName())
                .map(|s| s.to_string());

            let ns_app = NSApplication::sharedApplication(mtm);
            let pres = ns_app.currentSystemPresentationOptions();
            let is_fullscreen_app = pres
                .contains(objc2_app_kit::NSApplicationPresentationOptions::FullScreen)
                || pres.contains(objc2_app_kit::NSApplicationPresentationOptions::HideMenuBar);

            Ok(SystemSnapshot {
                active_display_id,
                display_count,
                is_fullscreen_app,
                frontmost_app: frontmost,
                is_awake: true,
            })
        })();
        let _ = tx.send(res);
    })
    .map_err(|e| format!("run_on_main_thread failed: {e}"))?;

    rx.recv()
        .map_err(|e| format!("system query reply dropped: {e}"))?
}

impl SystemProvider for MacosSystemProvider {
    fn snapshot(&self, app: &AppHandle) -> ProviderFuture<'_, ProviderState<SystemSnapshot>> {
        let handle = app.clone();
        Box::pin(async move {
            match tokio::time::timeout(
                OS_CALL_TIMEOUT,
                tokio::task::spawn_blocking(move || query_macos_system_sync(&handle)),
            )
            .await
            {
                Ok(Ok(Ok(data))) => ProviderState::Ready { data },
                Ok(Ok(Err(err))) => ProviderState::Unavailable {
                    reason: err,
                    fix_hint: "Unable to query macOS workspace state".into(),
                    permission: None,
                },
                _ => ProviderState::Unavailable {
                    reason: "Timed out querying system state".into(),
                    fix_hint: "Retry".into(),
                    permission: None,
                },
            }
        })
    }

    fn subscribe(
        &self,
        app: AppHandle,
        tx: mpsc::Sender<ProviderState<SystemSnapshot>>,
    ) -> ProviderFuture<'_, Result<(), String>> {
        Box::pin(async move {
            // Register NSWorkspace space/app notifications to log/trigger wakes cleanly,
            // plus a >= 1500 ms state diff loop so updates are reliable and < 1% CPU.
            let wakeup = Arc::new(tokio::sync::Notify::new());
            let wakeup_clone = wakeup.clone();
            let _ = app.run_on_main_thread(move || {
                let ws_center = NSWorkspace::sharedWorkspace().notificationCenter();
                let w1 = wakeup_clone.clone();
                let b1 = RcBlock::new(move |_n: NonNull<NSNotification>| w1.notify_one());
                let obs1 = unsafe {
                    ws_center.addObserverForName_object_queue_usingBlock(
                        Some(NSWorkspaceDidActivateApplicationNotification),
                        None,
                        None,
                        &b1,
                    )
                };
                let w2 = wakeup_clone;
                let b2 = RcBlock::new(move |_n: NonNull<NSNotification>| w2.notify_one());
                let obs2 = unsafe {
                    ws_center.addObserverForName_object_queue_usingBlock(
                        Some(NSWorkspaceActiveSpaceDidChangeNotification),
                        None,
                        None,
                        &b2,
                    )
                };
                std::mem::forget(obs1);
                std::mem::forget(obs2);
            });

            tokio::spawn(async move {
                let mut last: Option<ProviderState<SystemSnapshot>> = None;
                loop {
                    let next = MacosSystemProvider.snapshot(&app).await;
                    if last.as_ref() != Some(&next) {
                        if tx.send(next.clone()).await.is_err() {
                            return;
                        }
                        last = Some(next);
                    }
                    tokio::select! {
                        _ = tokio::time::sleep(SYSTEM_POLL_INTERVAL) => {}
                        _ = wakeup.notified() => {
                            tokio::time::sleep(Duration::from_millis(500)).await;
                        }
                    }
                }
            });
            Ok(())
        })
    }
}

struct MacosHudProvider;

impl HudProvider for MacosHudProvider {
    fn snapshot(&self) -> ProviderFuture<'_, ProviderState<HudSnapshot>> {
        Box::pin(async move {
            let trusted = unsafe { AXIsProcessTrusted() };
            if !trusted {
                return ProviderState::Unavailable {
                    reason: "Accessibility permission required for Volume/Brightness HUD replacement (stretch goal)".into(),
                    fix_hint: "Grant Accessibility access in System Settings -> Privacy & Security -> Accessibility".into(),
                    permission: Some(PermissionKind::Accessibility),
                };
            }
            ProviderState::Ready {
                data: HudSnapshot {
                    available: true,
                    stub_only: true,
                    kind: HudKind::Volume,
                    level: 0.5,
                    muted: false,
                },
            }
        })
    }

    fn permission_state(&self) -> ProviderFuture<'_, PermissionState> {
        Box::pin(async move {
            if unsafe { AXIsProcessTrusted() } {
                PermissionState::Granted
            } else {
                PermissionState::NotDetermined
            }
        })
    }

    fn request_permission(&self) -> ProviderFuture<'_, PermissionState> {
        Box::pin(async move {
            let trusted = unsafe {
                let key = CFString::new("AXTrustedCheckOptionPrompt");
                let val = CFBoolean::true_value();
                let dict = CFDictionary::from_CFType_pairs(&[(key.as_CFType(), val.as_CFType())]);
                AXIsProcessTrustedWithOptions(dict.as_concrete_TypeRef().cast())
            };
            if trusted {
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
            let _ = tx.send(self.snapshot().await).await;
            Ok(())
        })
    }
}
