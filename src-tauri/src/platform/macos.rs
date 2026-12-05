use std::ffi::c_void;
use std::ptr::NonNull;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex, OnceLock};

use block2::RcBlock;
use objc2::rc::Retained;
use objc2::runtime::{AnyClass, AnyObject, Bool, ClassBuilder, Sel};
use objc2::{msg_send, sel, MainThreadMarker};
use objc2_app_kit::{
    NSApplication, NSApplicationActivationPolicy,
    NSApplicationDidChangeScreenParametersNotification, NSColor, NSEvent, NSEventMask,
    NSMainMenuWindowLevel, NSScreen, NSView, NSWindow, NSWindowCollectionBehavior,
    NSWindowOrderingMode, NSWorkspace, NSWorkspaceAccessibilityDisplayOptionsDidChangeNotification,
    NSWorkspaceDidWakeNotification,
};
use objc2_foundation::{
    NSNotification, NSNotificationCenter, NSPoint, NSProcessInfo, NSRect, NSSize, NSString,
};
use tauri::{AppHandle, WebviewWindow};

use crate::platform::{
    AccessibilityCallback, CursorWakeCallback, PlatformBackend, RepositionCallback,
};
use crate::types::{
    DisplayInfo, GlassCapabilities, GlassRegionConfig, GlassTier, LogicalPoint, LogicalRect,
};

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
}

impl MacosBackend {
    pub fn new() -> Self {
        Self {
            observers: Mutex::new(Vec::new()),
            glass_view: Arc::new(Mutex::new(None)),
            primary_height_bits: AtomicU64::new(0.0_f64.to_bits()),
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

/// Registers (once) a zero-ivar runtime subclass of Tauri's `NSWindow` class that
/// rejects key/main window status so clicks inside the island never steal focus
/// from the frontmost application.
fn ensure_non_activating_subclass(base_class: &AnyClass) -> &'static AnyClass {
    static SUBCLASS: OnceLock<&'static AnyClass> = OnceLock::new();
    SUBCLASS.get_or_init(|| {
        let name = c"BNotchNonActivatingWindow";
        if let Some(existing) = AnyClass::get(name) {
            return existing;
        }
        let mut builder = ClassBuilder::new(name, base_class)
            .expect("failed to register BNotchNonActivatingWindow subclass");

        extern "C" fn return_no(_this: NonNull<AnyObject>, _cmd: Sel) -> Bool {
            Bool::NO
        }

        let imp: extern "C" fn(NonNull<AnyObject>, Sel) -> Bool = return_no;
        unsafe {
            builder.add_method(sel!(canBecomeKeyWindow), imp);
            builder.add_method(sel!(canBecomeMainWindow), imp);
        }

        builder.register()
    })
}

fn configure_ns_window(ns_window_ptr: *mut c_void) -> Result<(), String> {
    let ptr = NonNull::new(ns_window_ptr.cast::<NSWindow>())
        .ok_or_else(|| "null NSWindow pointer".to_string())?;

    unsafe {
        let ns_window = ptr.as_ref();

        // Install zero-ivar non-activating subclass so clicking never steals focus.
        let obj: &AnyObject = ptr.cast().as_ref();
        let current_class = obj.class();
        let target_class = ensure_non_activating_subclass(current_class);
        if current_class != target_class {
            objc2::ffi::object_setClass(
                ns_window_ptr.cast::<AnyObject>(),
                (target_class as *const AnyClass).cast(),
            );
        }

        ns_window.setOpaque(false);
        ns_window.setBackgroundColor(Some(&NSColor::clearColor()));
        ns_window.setHasShadow(false);
        ns_window.setHidesOnDeactivate(false);
        ns_window.setCanHide(false);

        // Sit cleanly above the macOS menu bar and fullscreen spaces.
        ns_window.setLevel(NSMainMenuWindowLevel + 3);
        ns_window.setCollectionBehavior(
            NSWindowCollectionBehavior::CanJoinAllSpaces
                | NSWindowCollectionBehavior::FullScreenAuxiliary
                | NSWindowCollectionBehavior::Stationary
                | NSWindowCollectionBehavior::IgnoresCycle,
        );

        let content_view = ns_window.contentView();
        if let Some(view) = content_view {
            let _: () = msg_send![&*view, setWantsLayer: true];
        }
    }

    Ok(())
}

impl PlatformBackend for MacosBackend {
    fn init_app_policy(&self) -> Result<(), String> {
        let mtm = MainThreadMarker::new()
            .ok_or_else(|| "init_app_policy must run on the main thread".to_string())?;
        let app = NSApplication::sharedApplication(mtm);
        app.setActivationPolicy(NSApplicationActivationPolicy::Accessory);
        Ok(())
    }

    fn configure_island_window(&self, window: &WebviewWindow) -> Result<(), String> {
        let win = window.clone();
        let (tx, rx) = std::sync::mpsc::channel();
        window
            .run_on_main_thread(move || {
                let res = win
                    .ns_window()
                    .map_err(|e| format!("failed to get ns_window: {e}"))
                    .and_then(configure_ns_window);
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
                        ptr.as_ref().setFrame_display(cocoa_rect, true);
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

                // 1. Display / resolution / notch parameter changes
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

                // 2. System sleep/wake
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

                // 3. Accessibility display preference changes (Reduce Transparency / Contrast / Motion)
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

                // 4. Global mouse-move monitor (wakes the <=60 Hz poller when cursor moves)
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
}
