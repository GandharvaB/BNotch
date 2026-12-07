use std::ffi::c_void;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::Duration;

use base64::engine::general_purpose::STANDARD as BASE64_STANDARD;
use base64::Engine;
use tauri::window::{Effect, EffectsBuilder};
use tauri::{AppHandle, WebviewWindow};
use tokio::sync::mpsc;
use windows::core::{s, w, HSTRING, PCWSTR};
use windows::Foundation::TypedEventHandler;
use windows::Media::Control::{
    GlobalSystemMediaTransportControlsSession, GlobalSystemMediaTransportControlsSessionManager,
    GlobalSystemMediaTransportControlsSessionPlaybackStatus,
};
use windows::Storage::Streams::{Buffer, InputStreamOptions};
use windows::Win32::Foundation::{BOOL, HWND, LPARAM, LRESULT, POINT, RECT, WPARAM};
use windows::Win32::Graphics::Gdi::{
    CreateRoundRectRgn, DeleteObject, EnumDisplayMonitors, GetMonitorInfoW, MonitorFromPoint,
    MonitorFromWindow, SetWindowRgn, HDC, HMONITOR, HRGN, MONITORINFO, MONITORINFOEXW,
    MONITOR_DEFAULTTONEAREST, MONITOR_DEFAULTTOPRIMARY,
};
use windows::Win32::Storage::FileSystem::GetDriveTypeW;
use windows::Win32::System::Com::{CoInitializeEx, COINIT_MULTITHREADED};
use windows::Win32::System::LibraryLoader::{GetModuleHandleW, GetProcAddress};
use windows::Win32::System::Ole::{IDropSource, OleInitialize, DROPEFFECT_COPY, DROPEFFECT_LINK};
use windows::Win32::System::Power::{GetSystemPowerStatus, SYSTEM_POWER_STATUS};
use windows::Win32::System::Registry::{RegGetValueW, HKEY_CURRENT_USER, RRF_RT_REG_DWORD};
use windows::Win32::System::SystemInformation::OSVERSIONINFOW;
use windows::Win32::System::WindowsProgramming::DRIVE_REMOTE;
use windows::Win32::UI::Accessibility::{HCF_HIGHCONTRASTON, HIGHCONTRASTW};
use windows::Win32::UI::HiDpi::{GetDpiForMonitor, MDT_EFFECTIVE_DPI};
use windows::Win32::UI::Input::KeyboardAndMouse::GetAsyncKeyState;
use windows::Win32::UI::Shell::Common::ITEMIDLIST;
use windows::Win32::UI::Shell::{
    CIDLData_CreateFromIDArray, ILCreateFromPathW, ILFree, SHDoDragDrop, ShellExecuteW,
};
use windows::Win32::UI::WindowsAndMessaging::{
    CreateWindowExW, DefWindowProcW, DispatchMessageW, GetCursorPos, GetForegroundWindow,
    GetMessageW, GetWindowLongPtrW, GetWindowRect, GetWindowTextW, RegisterClassW,
    SetForegroundWindow, SetWindowLongPtrW, SetWindowPos, SystemParametersInfoW, TranslateMessage,
    GWLP_USERDATA, GWL_EXSTYLE, HWND_MESSAGE, HWND_TOPMOST, MONITORINFOF_PRIMARY, MSG,
    PBT_APMPOWERSTATUSCHANGE, PBT_APMRESUMEAUTOMATIC, PBT_APMRESUMESUSPEND,
    SPI_GETCLIENTAREAANIMATION, SPI_GETHIGHCONTRAST, SWP_FRAMECHANGED, SWP_NOACTIVATE, SWP_NOMOVE,
    SWP_NOSIZE, SWP_NOZORDER, SW_SHOWNORMAL, SYSTEM_PARAMETERS_INFO_UPDATE_FLAGS, WM_DISPLAYCHANGE,
    WM_DPICHANGED, WM_POWERBROADCAST, WM_SETTINGCHANGE, WM_SYSCOLORCHANGE, WM_THEMECHANGED,
    WNDCLASSW, WS_EX_APPWINDOW, WS_EX_NOACTIVATE, WS_EX_TOOLWINDOW,
};

use crate::artwork::ArtworkPaletteCache;
use crate::ics;
use crate::platform::{
    AccessibilityCallback, CalendarProvider, CursorWakeCallback, HudProvider, MediaProvider,
    NotificationProvider, PlatformBackend, PlatformProviders, PowerProvider, ProviderFuture,
    RepositionCallback, SystemProvider,
};
use crate::provider_types::{
    CalendarInfo, CalendarSnapshot, HudSnapshot, MediaControlCommand, MediaSnapshot,
    NotificationItem, NotificationSnapshot, PermissionKind, PermissionState, PowerSnapshot,
    ProviderState, SystemSnapshot,
};
use crate::types::{
    DisplayInfo, GlassCapabilities, GlassRegionConfig, GlassTier, LogicalPoint, LogicalRect,
};

const DEFAULT_DPI: f64 = 96.0;
const WIN11_BUILD_THRESHOLD: u32 = 22000;
const OS_CALL_TIMEOUT: Duration = Duration::from_secs(2);
const POWER_POLL_INTERVAL: Duration = Duration::from_secs(5);
const SYSTEM_POLL_INTERVAL: Duration = Duration::from_millis(1500);

struct EventCallbacks {
    on_reposition: RepositionCallback,
    on_accessibility_change: AccessibilityCallback,
}

pub struct WindowsBackend {
    acrylic_active: AtomicBool,
    allow_key_focus: AtomicBool,
}

impl WindowsBackend {
    pub fn new() -> Self {
        Self {
            acrylic_active: AtomicBool::new(false),
            allow_key_focus: AtomicBool::new(false),
        }
    }
}

fn hwnd_from_window(window: &WebviewWindow) -> Result<HWND, String> {
    let raw = window
        .hwnd()
        .map_err(|e| format!("failed to get HWND: {e}"))?;
    Ok(HWND(raw.0))
}

fn apply_island_ex_styles_with_focus(hwnd: HWND, force_frame_changed: bool, allow_key_focus: bool) {
    unsafe {
        let current = GetWindowLongPtrW(hwnd, GWL_EXSTYLE) as u32;
        let base = (current & !WS_EX_APPWINDOW.0) | WS_EX_TOOLWINDOW.0;
        let updated = if allow_key_focus {
            base & !WS_EX_NOACTIVATE.0
        } else {
            base | WS_EX_NOACTIVATE.0
        };
        if updated != current {
            SetWindowLongPtrW(hwnd, GWL_EXSTYLE, updated as isize);
        }

        let flags = if force_frame_changed {
            SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_FRAMECHANGED
        } else {
            SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE
        };
        let _ = SetWindowPos(hwnd, HWND_TOPMOST, 0, 0, 0, 0, flags);
    }
}

fn apply_island_ex_styles(hwnd: HWND, force_frame_changed: bool) {
    apply_island_ex_styles_with_focus(hwnd, force_frame_changed, false);
}

fn query_windows_version() -> (u32, u32, u32) {
    type RtlGetVersionFn = unsafe extern "system" fn(*mut OSVERSIONINFOW) -> i32;
    unsafe {
        let Ok(ntdll) = GetModuleHandleW(w!("ntdll.dll")) else {
            return (10, 0, 0);
        };
        let Some(proc_addr) = GetProcAddress(ntdll, s!("RtlGetVersion")) else {
            return (10, 0, 0);
        };
        let rtl_get_version: RtlGetVersionFn = std::mem::transmute(proc_addr);
        let mut info = OSVERSIONINFOW {
            dwOSVersionInfoSize: std::mem::size_of::<OSVERSIONINFOW>() as u32,
            ..Default::default()
        };
        if rtl_get_version(&mut info) == 0 {
            return (info.dwMajorVersion, info.dwMinorVersion, info.dwBuildNumber);
        }
    }
    (10, 0, 0)
}

fn query_reduce_transparency() -> bool {
    let mut val: u32 = 1;
    let mut size = std::mem::size_of::<u32>() as u32;
    unsafe {
        let status = RegGetValueW(
            HKEY_CURRENT_USER,
            w!("Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize"),
            w!("EnableTransparency"),
            RRF_RT_REG_DWORD,
            None,
            Some((&mut val as *mut u32).cast()),
            Some(&mut size),
        );
        if status.is_ok() {
            return val == 0;
        }
    }
    false
}

fn query_increase_contrast() -> bool {
    let mut hc = HIGHCONTRASTW {
        cbSize: std::mem::size_of::<HIGHCONTRASTW>() as u32,
        ..Default::default()
    };
    unsafe {
        if SystemParametersInfoW(
            SPI_GETHIGHCONTRAST,
            hc.cbSize,
            Some((&mut hc as *mut HIGHCONTRASTW).cast()),
            SYSTEM_PARAMETERS_INFO_UPDATE_FLAGS(0),
        )
        .is_ok()
        {
            return (hc.dwFlags.0 & HCF_HIGHCONTRASTON.0) != 0;
        }
    }
    false
}

fn query_reduce_motion() -> bool {
    let mut animations_enabled = BOOL(1);
    unsafe {
        if SystemParametersInfoW(
            SPI_GETCLIENTAREAANIMATION,
            0,
            Some((&mut animations_enabled as *mut BOOL).cast()),
            SYSTEM_PARAMETERS_INFO_UPDATE_FLAGS(0),
        )
        .is_ok()
        {
            return !animations_enabled.as_bool();
        }
    }
    false
}

fn query_windows_capabilities() -> GlassCapabilities {
    let (major, minor, build) = query_windows_version();
    let is_win11 = major >= 10 && build >= WIN11_BUILD_THRESHOLD;
    let reduce_transparency = query_reduce_transparency();
    let increase_contrast = query_increase_contrast();
    let reduce_motion = query_reduce_motion();

    let native = is_win11 && !reduce_transparency;
    let tier = if native { GlassTier::B } else { GlassTier::C };

    GlassCapabilities {
        native,
        tier,
        os: format!("Windows {major}.{minor}.{build}"),
        reduce_transparency,
        increase_contrast,
        reduce_motion,
    }
}

fn monitor_scale_factor(hmonitor: HMONITOR) -> f64 {
    let mut dpi_x: u32 = 96;
    let mut dpi_y: u32 = 96;
    unsafe {
        if GetDpiForMonitor(hmonitor, MDT_EFFECTIVE_DPI, &mut dpi_x, &mut dpi_y).is_ok()
            && dpi_x > 0
        {
            return f64::from(dpi_x) / DEFAULT_DPI;
        }
    }
    1.0
}

unsafe extern "system" fn enum_monitor_proc(
    hmonitor: HMONITOR,
    _hdc: HDC,
    _rect: *mut RECT,
    lparam: LPARAM,
) -> BOOL {
    let list = &mut *(lparam.0 as *mut Vec<DisplayInfo>);
    let mut info = MONITORINFOEXW::default();
    info.monitorInfo.cbSize = std::mem::size_of::<MONITORINFOEXW>() as u32;

    if GetMonitorInfoW(hmonitor, &mut info.monitorInfo).as_bool() {
        let rc = info.monitorInfo.rcMonitor;
        let scale = monitor_scale_factor(hmonitor);
        let is_primary = (info.monitorInfo.dwFlags & MONITORINFOF_PRIMARY) != 0;

        let name_len = info
            .szDevice
            .iter()
            .position(|&c| c == 0)
            .unwrap_or(info.szDevice.len());
        let id = String::from_utf16_lossy(&info.szDevice[..name_len]);

        let bounds = LogicalRect::new(
            f64::from(rc.left) / scale,
            f64::from(rc.top) / scale,
            f64::from(rc.right - rc.left) / scale,
            f64::from(rc.bottom - rc.top) / scale,
        );

        list.push(DisplayInfo {
            id: if id.is_empty() {
                format!("win-monitor-{}", list.len())
            } else {
                id
            },
            is_primary,
            bounds,
            scale_factor: scale,
            safe_area_top: 0.0,
            aux_top_left: None,
            aux_top_right: None,
        });
    }

    BOOL(1)
}

unsafe extern "system" fn message_wnd_proc(
    hwnd: HWND,
    msg: u32,
    wparam: WPARAM,
    lparam: LPARAM,
) -> LRESULT {
    if msg == WM_DISPLAYCHANGE || msg == WM_DPICHANGED {
        if let Some(cbs) = callbacks_from_userdata(hwnd) {
            (cbs.on_reposition)();
        }
    } else if msg == WM_POWERBROADCAST {
        let event = wparam.0 as u32;
        if event == PBT_APMRESUMEAUTOMATIC
            || event == PBT_APMRESUMESUSPEND
            || event == PBT_APMPOWERSTATUSCHANGE
        {
            if let Some(cbs) = callbacks_from_userdata(hwnd) {
                (cbs.on_reposition)();
            }
        }
    } else if msg == WM_SETTINGCHANGE || msg == WM_THEMECHANGED || msg == WM_SYSCOLORCHANGE {
        if let Some(cbs) = callbacks_from_userdata(hwnd) {
            (cbs.on_accessibility_change)();
        }
    }
    DefWindowProcW(hwnd, msg, wparam, lparam)
}

unsafe fn callbacks_from_userdata(hwnd: HWND) -> Option<&'static EventCallbacks> {
    let ptr = GetWindowLongPtrW(hwnd, GWLP_USERDATA) as *const EventCallbacks;
    if ptr.is_null() {
        None
    } else {
        Some(&*ptr)
    }
}

impl PlatformBackend for WindowsBackend {
    fn init_app_policy(&self) -> Result<(), String> {
        Ok(())
    }

    fn configure_island_window(&self, window: &WebviewWindow) -> Result<(), String> {
        let hwnd = hwnd_from_window(window)?;
        apply_island_ex_styles(hwnd, true);
        Ok(())
    }

    fn reapply_styles_after_cursor_toggle(&self, window: &WebviewWindow) -> Result<(), String> {
        let hwnd = hwnd_from_window(window)?;
        apply_island_ex_styles_with_focus(hwnd, false, self.allow_key_focus.load(Ordering::SeqCst));
        Ok(())
    }

    fn displays(&self, _app: &AppHandle) -> Result<Vec<DisplayInfo>, String> {
        let mut displays = Vec::<DisplayInfo>::new();
        let ptr = (&mut displays as *mut Vec<DisplayInfo>) as isize;
        unsafe {
            let ok =
                EnumDisplayMonitors(HDC::default(), None, Some(enum_monitor_proc), LPARAM(ptr));
            if !ok.as_bool() && displays.is_empty() {
                return Err("EnumDisplayMonitors failed".into());
            }
        }
        Ok(displays)
    }

    fn set_window_frame(&self, window: &WebviewWindow, bounds: LogicalRect) -> Result<(), String> {
        let hwnd = hwnd_from_window(window)?;
        let primary_monitor =
            unsafe { MonitorFromPoint(POINT { x: 0, y: 0 }, MONITOR_DEFAULTTOPRIMARY) };
        let scale = monitor_scale_factor(primary_monitor);

        let phys_x = (bounds.x * scale).round() as i32;
        let phys_y = (bounds.y * scale).round() as i32;
        let phys_w = (bounds.width * scale).round() as i32;
        let phys_h = (bounds.height * scale).round() as i32;

        unsafe {
            SetWindowPos(
                hwnd,
                HWND_TOPMOST,
                phys_x,
                phys_y,
                phys_w,
                phys_h,
                SWP_NOACTIVATE | SWP_NOZORDER,
            )
            .map_err(|e| format!("SetWindowPos failed: {e}"))?;
        }
        apply_island_ex_styles(hwnd, false);
        Ok(())
    }

    fn cursor_position(&self) -> Option<LogicalPoint> {
        let mut pt = POINT::default();
        unsafe {
            if GetCursorPos(&mut pt).is_err() {
                return None;
            }
            let hmonitor = MonitorFromPoint(pt, MONITOR_DEFAULTTOPRIMARY);
            let scale = monitor_scale_factor(hmonitor);
            Some(LogicalPoint {
                x: f64::from(pt.x) / scale,
                y: f64::from(pt.y) / scale,
            })
        }
    }

    fn start_event_watchers(
        &self,
        _app: AppHandle,
        on_reposition: RepositionCallback,
        _on_cursor_wake: CursorWakeCallback,
        on_accessibility_change: AccessibilityCallback,
    ) -> Result<(), String> {
        std::thread::Builder::new()
            .name("bnotch-win-events".into())
            .spawn(move || unsafe {
                let hinstance = GetModuleHandleW(None).unwrap_or_default();
                let class_name: PCWSTR = w!("BNotchEventListenerWindow");
                let wc = WNDCLASSW {
                    lpfnWndProc: Some(message_wnd_proc),
                    hInstance: hinstance.into(),
                    lpszClassName: class_name,
                    ..Default::default()
                };
                let _ = RegisterClassW(&wc);

                let cb_box = Box::new(EventCallbacks {
                    on_reposition,
                    on_accessibility_change,
                });
                let cb_raw = Box::into_raw(cb_box);

                let hwnd = CreateWindowExW(
                    Default::default(),
                    class_name,
                    w!("BNotchEventListener"),
                    Default::default(),
                    0,
                    0,
                    0,
                    0,
                    HWND_MESSAGE,
                    None,
                    hinstance,
                    Some(cb_raw.cast::<c_void>()),
                );

                if let Ok(hwnd) = hwnd {
                    let _ = SetWindowLongPtrW(hwnd, GWLP_USERDATA, cb_raw as isize);
                    let mut msg = MSG::default();
                    while GetMessageW(&mut msg, HWND::default(), 0, 0).as_bool() {
                        let _ = TranslateMessage(&msg);
                        DispatchMessageW(&msg);
                    }
                }
            })
            .map_err(|e| format!("failed to spawn Windows event listener thread: {e}"))?;

        Ok(())
    }

    fn needs_coarse_cursor_wake(&self) -> bool {
        true
    }

    fn glass_capabilities(&self, _app: &AppHandle) -> Result<GlassCapabilities, String> {
        Ok(query_windows_capabilities())
    }

    fn set_glass_region(
        &self,
        window: &WebviewWindow,
        config: GlassRegionConfig,
    ) -> Result<(), String> {
        let caps = query_windows_capabilities();
        let hwnd = hwnd_from_window(window)?;
        let should_enable = caps.native && config.enabled && config.bounds.is_some();

        if !should_enable {
            if self.acrylic_active.swap(false, Ordering::SeqCst) {
                let _ = window.set_effects(None);
                unsafe {
                    let _ = SetWindowRgn(hwnd, HRGN::default(), BOOL(1));
                }
                apply_island_ex_styles(hwnd, false);
            }
            return Ok(());
        }

        if !self.acrylic_active.swap(true, Ordering::SeqCst) {
            let tint = if config.is_dark {
                tauri::window::Color(16, 18, 24, 150)
            } else {
                tauri::window::Color(242, 246, 252, 160)
            };
            let _ = window.set_effects(Some(
                EffectsBuilder::new()
                    .effect(Effect::Acrylic)
                    .color(tint)
                    .build(),
            ));
        }

        if let Some(bounds) = config.bounds {
            let primary_monitor =
                unsafe { MonitorFromPoint(POINT { x: 0, y: 0 }, MONITOR_DEFAULTTOPRIMARY) };
            let scale = monitor_scale_factor(primary_monitor);
            let left = (bounds.x * scale).round() as i32;
            let top = (bounds.y * scale).round() as i32;
            let right = ((bounds.x + bounds.width) * scale).round() as i32;
            let bottom = ((bounds.y + bounds.height) * scale).round() as i32;
            let ellipse = (config.corner_radius * 2.0 * scale).round() as i32;

            unsafe {
                let rgn = CreateRoundRectRgn(left, top, right, bottom, ellipse, ellipse);
                if !rgn.is_invalid() && SetWindowRgn(hwnd, rgn, BOOL(1)) == 0 {
                    let _ = DeleteObject(rgn);
                }
            }
        }

        apply_island_ex_styles(hwnd, false);
        Ok(())
    }

    fn open_permission_settings(&self, kind: PermissionKind) -> Result<(), String> {
        let uri = match kind {
            PermissionKind::Notifications => w!("ms-settings:privacy-notifications"),
            PermissionKind::Calendar => w!("ms-settings:privacy-calendar"),
            PermissionKind::Accessibility => w!("ms-settings:easeofaccess-display"),
        };
        unsafe {
            ShellExecuteW(
                HWND::default(),
                w!("open"),
                uri,
                PCWSTR::null(),
                PCWSTR::null(),
                SW_SHOWNORMAL,
            );
        }
        Ok(())
    }

    fn camera_permission_state(&self) -> PermissionState {
        PermissionState::NotDetermined
    }

    fn request_camera_permission(&self) -> ProviderFuture<'_, PermissionState> {
        Box::pin(async move { PermissionState::Granted })
    }

    fn open_camera_settings(&self) -> Result<(), String> {
        unsafe {
            ShellExecuteW(
                HWND::default(),
                w!("open"),
                w!("ms-settings:privacy-webcam"),
                PCWSTR::null(),
                PCWSTR::null(),
                SW_SHOWNORMAL,
            );
        }
        Ok(())
    }

    fn create_providers(&self, _app: &AppHandle) -> PlatformProviders {
        let artwork_cache = Arc::new(ArtworkPaletteCache::default());
        PlatformProviders {
            media: Arc::new(WindowsMediaProvider { artwork_cache }),
            calendar: Arc::new(WindowsCalendarProvider),
            power: Arc::new(WindowsPowerProvider),
            notifications: Arc::new(WindowsNotificationProvider),
            system: Arc::new(WindowsSystemProvider),
            hud: Arc::new(WindowsHudProvider),
        }
    }

    fn set_keyboard_focus_allowed(
        &self,
        window: &WebviewWindow,
        allowed: bool,
    ) -> Result<(), String> {
        self.allow_key_focus.store(allowed, Ordering::SeqCst);
        let hwnd = hwnd_from_window(window)?;
        apply_island_ex_styles_with_focus(hwnd, false, allowed);
        if allowed {
            unsafe {
                let _ = SetForegroundWindow(hwnd);
            }
        }
        Ok(())
    }

    fn is_external_drag_near_top(&self, window_bounds: LogicalRect) -> bool {
        let left_down = unsafe { (GetAsyncKeyState(0x01) as u16) & 0x8000 != 0 };
        if !left_down {
            return false;
        }
        let Some(cursor) = self.cursor_position() else {
            return false;
        };
        window_bounds.contains(cursor) && cursor.y <= window_bounds.y + 150.0
    }

    fn is_network_volume(&self, path: &Path) -> bool {
        let raw = path.to_string_lossy();
        if raw.starts_with(r"\\") {
            return true;
        }
        if let Some(root) = path.ancestors().last() {
            let root_w = HSTRING::from(root.to_string_lossy().as_ref());
            let dtype = unsafe { GetDriveTypeW(PCWSTR::from_raw(root_w.as_ptr())) };
            return dtype == DRIVE_REMOTE;
        }
        false
    }

    fn file_thumbnail_or_icon_data_url(&self, _path: &Path) -> Option<String> {
        None
    }

    fn start_native_file_drag(
        &self,
        window: &WebviewWindow,
        paths: &[PathBuf],
    ) -> Result<(), String> {
        if paths.is_empty() {
            return Err("no file paths specified for drag".into());
        }
        let owned: Vec<String> = paths
            .iter()
            .map(|p| p.to_string_lossy().to_string())
            .collect();
        let win = window.clone();
        let (tx, rx) = std::sync::mpsc::channel();
        window
            .run_on_main_thread(move || {
                let res: Result<(), String> = (|| {
                    let hwnd = hwnd_from_window(&win)?;
                    unsafe {
                        let _ = OleInitialize(None);
                        let mut pidls: Vec<*const ITEMIDLIST> = Vec::with_capacity(owned.len());
                        for p in &owned {
                            let h = HSTRING::from(p.as_str());
                            let pidl = ILCreateFromPathW(PCWSTR::from_raw(h.as_ptr()));
                            if !pidl.is_null() {
                                pidls.push(pidl as *const ITEMIDLIST);
                            }
                        }
                        if pidls.is_empty() {
                            return Err("no valid paths for Windows shell drag".into());
                        }
                        let root = ITEMIDLIST::default();
                        let data_obj = CIDLData_CreateFromIDArray(&root, Some(&pidls))
                            .map_err(|e| format!("CIDLData_CreateFromIDArray failed: {e}"));
                        let drag_res = match data_obj {
                            Ok(obj) => SHDoDragDrop(
                                hwnd,
                                &obj,
                                None::<&IDropSource>,
                                DROPEFFECT_COPY | DROPEFFECT_LINK,
                            )
                            .map(|_| ())
                            .map_err(|e| format!("SHDoDragDrop failed: {e}")),
                            Err(e) => Err(e),
                        };
                        for pidl in pidls {
                            ILFree(Some(pidl));
                        }
                        drag_res
                    }
                })();
                let _ = tx.send(res);
            })
            .map_err(|e| format!("failed scheduling Windows drag on main thread: {e}"))?;
        rx.recv()
            .map_err(|e| format!("Windows drag reply dropped: {e}"))?
    }

    fn reveal_in_file_manager(&self, path: &Path) -> Result<(), String> {
        std::process::Command::new("explorer.exe")
            .arg(format!("/select,{}", path.display()))
            .spawn()
            .map_err(|e| format!("failed to reveal file in Explorer: {e}"))?;
        Ok(())
    }

    fn open_with_app(&self, app_target: &str, paths: &[PathBuf]) -> Result<(), String> {
        let mut cmd = std::process::Command::new(app_target);
        for p in paths {
            cmd.arg(p);
        }
        cmd.spawn()
            .map_err(|e| format!("failed to open files with {app_target}: {e}"))?;
        Ok(())
    }
}

struct WindowsMediaProvider {
    artwork_cache: Arc<ArtworkPaletteCache>,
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

fn read_gsmtc_snapshot_sync(cache: &ArtworkPaletteCache) -> Result<MediaSnapshot, String> {
    unsafe {
        let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
    }
    let manager = GlobalSystemMediaTransportControlsSessionManager::RequestAsync()
        .map_err(|e| format!("GSMTC RequestAsync failed: {e}"))?
        .get()
        .map_err(|e| format!("GSMTC await failed: {e}"))?;

    let Ok(session) = manager.GetCurrentSession() else {
        return Ok(empty_media_snapshot());
    };

    let props = session
        .TryGetMediaPropertiesAsync()
        .map_err(|e| format!("TryGetMediaPropertiesAsync failed: {e}"))?
        .get()
        .map_err(|e| format!("MediaProperties await failed: {e}"))?;

    let title = props.Title().map(|s| s.to_string()).unwrap_or_default();
    let artist = props.Artist().map(|s| s.to_string()).unwrap_or_default();
    let album = props
        .AlbumTitle()
        .map(|s| s.to_string())
        .unwrap_or_default();
    let source_app = session
        .SourceAppUserModelId()
        .map(|s| s.to_string())
        .unwrap_or_else(|_| "Windows Media".into());

    let playback = session.GetPlaybackInfo().ok();
    let is_playing = playback
        .as_ref()
        .and_then(|p| p.PlaybackStatus().ok())
        .is_some_and(|st| st == GlobalSystemMediaTransportControlsSessionPlaybackStatus::Playing);

    let timeline = session.GetTimelineProperties().ok();
    let duration_sec = timeline
        .as_ref()
        .and_then(|t| t.EndTime().ok())
        .map(|ts| ts.Duration as f64 / 10_000_000.0)
        .unwrap_or(0.0);
    let position_sec = timeline
        .as_ref()
        .and_then(|t| t.Position().ok())
        .map(|ts| ts.Duration as f64 / 10_000_000.0)
        .unwrap_or(0.0);

    let track_id = format!("{source_app}:{artist}:{title}:{album}");
    let (artwork_data_url, dominant_color, accent_color) =
        extract_gsmtc_artwork(&props, &track_id, cache);

    Ok(MediaSnapshot {
        track_id,
        title,
        artist,
        album,
        artwork_data_url,
        dominant_color,
        accent_color,
        duration_sec: duration_sec.max(0.0),
        position_sec: position_sec.max(0.0),
        is_playing,
        source_app,
        can_play_pause: true,
        can_next: true,
        can_previous: true,
        can_seek: duration_sec > 0.0,
    })
}

fn extract_gsmtc_artwork(
    props: &windows::Media::Control::GlobalSystemMediaTransportControlsSessionMediaProperties,
    track_id: &str,
    cache: &ArtworkPaletteCache,
) -> (Option<String>, Option<String>, Option<String>) {
    let Ok(thumb_ref) = props.Thumbnail() else {
        return (None, None, None);
    };
    let Ok(stream_op) = thumb_ref.OpenReadAsync() else {
        return (None, None, None);
    };
    let Ok(stream) = stream_op.get() else {
        return (None, None, None);
    };
    let size = stream.Size().unwrap_or(0).min(2 * 1024 * 1024) as u32;
    if size == 0 {
        return (None, None, None);
    }
    let Ok(buf) = Buffer::Create(size) else {
        return (None, None, None);
    };
    let Ok(read_op) = stream.ReadAsync(&buf, size, InputStreamOptions::None) else {
        return (None, None, None);
    };
    let Ok(filled) = read_op.get() else {
        return (None, None, None);
    };
    let Ok(reader) = windows::Storage::Streams::DataReader::FromBuffer(&filled) else {
        return (None, None, None);
    };
    let len = filled.Length().unwrap_or(0) as usize;
    let mut bytes = vec![0u8; len];
    if reader.ReadBytes(&mut bytes).is_err() {
        return (None, None, None);
    }

    let mime = stream
        .ContentType()
        .map(|s| s.to_string())
        .unwrap_or_else(|_| "image/png".into());
    let b64 = BASE64_STANDARD.encode(&bytes);
    let palette = cache.get_or_extract(track_id, &bytes).ok();

    (
        Some(format!("data:{mime};base64,{b64}")),
        palette.as_ref().map(|p| p.dominant.clone()),
        palette.as_ref().map(|p| p.accent.clone()),
    )
}

fn control_gsmtc_sync(cmd: MediaControlCommand) -> Result<(), String> {
    unsafe {
        let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
    }
    let manager = GlobalSystemMediaTransportControlsSessionManager::RequestAsync()
        .map_err(|e| format!("GSMTC failed: {e}"))?
        .get()
        .map_err(|e| format!("GSMTC await failed: {e}"))?;
    let session = manager
        .GetCurrentSession()
        .map_err(|_| "No active Windows media session".to_string())?;

    let ok = match cmd {
        MediaControlCommand::Play => session
            .TryPlayAsync()
            .map_err(|e| format!("{e}"))?
            .get()
            .unwrap_or(false),
        MediaControlCommand::Pause => session
            .TryPauseAsync()
            .map_err(|e| format!("{e}"))?
            .get()
            .unwrap_or(false),
        MediaControlCommand::Next => session
            .TrySkipNextAsync()
            .map_err(|e| format!("{e}"))?
            .get()
            .unwrap_or(false),
        MediaControlCommand::Previous => session
            .TrySkipPreviousAsync()
            .map_err(|e| format!("{e}"))?
            .get()
            .unwrap_or(false),
        MediaControlCommand::Seek { position_sec } => {
            let ticks = (position_sec.max(0.0) * 10_000_000.0) as i64;
            session
                .TryChangePlaybackPositionAsync(ticks)
                .map_err(|e| format!("{e}"))?
                .get()
                .unwrap_or(false)
        }
    };

    if ok {
        Ok(())
    } else {
        Err("Windows media session rejected transport command".into())
    }
}

fn wire_session_events(
    session: &GlobalSystemMediaTransportControlsSession,
    wake_tx: &mpsc::Sender<()>,
) {
    let tx1 = wake_tx.clone();
    let _ = session.MediaPropertiesChanged(&TypedEventHandler::new(move |_, _| {
        let _ = tx1.try_send(());
        Ok(())
    }));
    let tx2 = wake_tx.clone();
    let _ = session.PlaybackInfoChanged(&TypedEventHandler::new(move |_, _| {
        let _ = tx2.try_send(());
        Ok(())
    }));
    let tx3 = wake_tx.clone();
    let _ = session.TimelinePropertiesChanged(&TypedEventHandler::new(move |_, _| {
        let _ = tx3.try_send(());
        Ok(())
    }));
}

impl MediaProvider for WindowsMediaProvider {
    fn snapshot(&self) -> ProviderFuture<'_, ProviderState<MediaSnapshot>> {
        let cache = self.artwork_cache.clone();
        Box::pin(async move {
            match tokio::time::timeout(
                OS_CALL_TIMEOUT,
                tokio::task::spawn_blocking(move || read_gsmtc_snapshot_sync(&cache)),
            )
            .await
            {
                Ok(Ok(Ok(data))) => ProviderState::Ready { data },
                Ok(Ok(Err(reason))) => ProviderState::Unavailable {
                    reason,
                    fix_hint: "Ensure Windows media session services are running".into(),
                    permission: None,
                },
                _ => ProviderState::Unavailable {
                    reason: "Windows GSMTC query timed out".into(),
                    fix_hint: "Retry".into(),
                    permission: None,
                },
            }
        })
    }

    fn control(&self, cmd: MediaControlCommand) -> ProviderFuture<'_, Result<(), String>> {
        Box::pin(async move {
            tokio::time::timeout(
                OS_CALL_TIMEOUT,
                tokio::task::spawn_blocking(move || control_gsmtc_sync(cmd)),
            )
            .await
            .map_err(|_| "Windows media control timed out".to_string())?
            .map_err(|e| format!("control task failed: {e}"))?
        })
    }

    fn subscribe(
        &self,
        tx: mpsc::Sender<ProviderState<MediaSnapshot>>,
    ) -> ProviderFuture<'_, Result<(), String>> {
        let cache = self.artwork_cache.clone();
        Box::pin(async move {
            let (wake_tx, mut wake_rx) = mpsc::channel::<()>(16);

            let wake_init = wake_tx.clone();
            std::thread::Builder::new()
                .name("bnotch-win-gsmtc".into())
                .spawn(move || unsafe {
                    let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
                    if let Ok(op) = GlobalSystemMediaTransportControlsSessionManager::RequestAsync()
                    {
                        if let Ok(manager) = op.get() {
                            let wake_sess = wake_init.clone();
                            let _ = manager.CurrentSessionChanged(&TypedEventHandler::new(
                                move |mgr: &Option<
                                    GlobalSystemMediaTransportControlsSessionManager,
                                >,
                                      _| {
                                    if let Some(m) = mgr {
                                        if let Ok(s) = m.GetCurrentSession() {
                                            wire_session_events(&s, &wake_sess);
                                        }
                                    }
                                    let _ = wake_sess.try_send(());
                                    Ok(())
                                },
                            ));

                            if let Ok(session) = manager.GetCurrentSession() {
                                wire_session_events(&session, &wake_init);
                            }
                            let _ = wake_init.try_send(());
                            // Keep manager & event tokens alive on this WinRT thread
                            loop {
                                std::thread::sleep(Duration::from_secs(3600));
                            }
                        }
                    }
                })
                .map_err(|e| format!("failed to spawn GSMTC thread: {e}"))?;

            tokio::spawn(async move {
                loop {
                    let c = cache.clone();
                    let next = match tokio::time::timeout(
                        OS_CALL_TIMEOUT,
                        tokio::task::spawn_blocking(move || read_gsmtc_snapshot_sync(&c)),
                    )
                    .await
                    {
                        Ok(Ok(Ok(data))) => ProviderState::Ready { data },
                        Ok(Ok(Err(reason))) => ProviderState::Unavailable {
                            reason,
                            fix_hint: "Ensure a Windows media session is active".into(),
                            permission: None,
                        },
                        _ => ProviderState::Unavailable {
                            reason: "Windows GSMTC read timed out".into(),
                            fix_hint: "Retry".into(),
                            permission: None,
                        },
                    };

                    if tx.send(next).await.is_err() {
                        return;
                    }
                    if wake_rx.recv().await.is_none() {
                        return;
                    }
                }
            });

            Ok(())
        })
    }
}

struct WindowsCalendarProvider;

impl CalendarProvider for WindowsCalendarProvider {
    fn list_calendars(&self) -> ProviderFuture<'_, ProviderState<Vec<CalendarInfo>>> {
        Box::pin(async move { ProviderState::Ready { data: Vec::new() } })
    }

    fn list_events(
        &self,
        start_ms: i64,
        end_ms: i64,
        ics_urls: &[String],
    ) -> ProviderFuture<'_, ProviderState<CalendarSnapshot>> {
        let urls = ics_urls.to_vec();
        Box::pin(async move {
            if urls.is_empty() {
                return ProviderState::Unavailable {
                    reason: "No ICS calendar URLs configured on Windows".into(),
                    fix_hint: "Add a calendar .ics subscription URL in Calendar settings".into(),
                    permission: None,
                };
            }

            let now_ms = chrono::Utc::now().timestamp_millis();
            let mut calendars = Vec::new();
            let mut events = Vec::new();

            for (idx, url) in urls.iter().enumerate() {
                match ics::fetch_ics_url(url).await {
                    Ok(body) => {
                        let cal_id = format!("ics-{idx}");
                        let (info, mut parsed) = ics::parse_ics_events(
                            &cal_id,
                            "ICS Calendar",
                            &body,
                            start_ms,
                            end_ms,
                            now_ms,
                        );
                        calendars.push(info);
                        events.append(&mut parsed);
                    }
                    Err(err) if urls.len() == 1 => {
                        return ProviderState::Unavailable {
                            reason: err,
                            fix_hint: "Verify your ICS subscription URL is reachable".into(),
                            permission: None,
                        };
                    }
                    Err(_) => {}
                }
            }

            events.sort_by_key(|e| e.start_ms);
            ProviderState::Ready {
                data: CalendarSnapshot { calendars, events },
            }
        })
    }

    fn permission_state(&self) -> ProviderFuture<'_, PermissionState> {
        Box::pin(async move { PermissionState::Granted })
    }

    fn request_permission(&self) -> ProviderFuture<'_, PermissionState> {
        Box::pin(async move { PermissionState::Granted })
    }
}

struct WindowsPowerProvider;

fn read_windows_power_sync() -> Result<PowerSnapshot, String> {
    let mut status = SYSTEM_POWER_STATUS::default();
    unsafe {
        GetSystemPowerStatus(&mut status)
            .map_err(|e| format!("GetSystemPowerStatus failed: {e}"))?;
    }

    let has_battery = (status.BatteryFlag & 128) == 0;
    let battery_percent = if has_battery && status.BatteryLifePercent <= 100 {
        Some(f32::from(status.BatteryLifePercent))
    } else {
        None
    };
    let is_charging = (status.BatteryFlag & 8) != 0;
    let on_ac_power = status.ACLineStatus == 1;
    let time_remaining_min = if status.BatteryLifeTime != u32::MAX {
        Some(status.BatteryLifeTime / 60)
    } else {
        None
    };

    Ok(PowerSnapshot {
        has_battery,
        battery_percent,
        is_charging,
        on_ac_power,
        time_remaining_min,
    })
}

impl PowerProvider for WindowsPowerProvider {
    fn snapshot(&self) -> ProviderFuture<'_, ProviderState<PowerSnapshot>> {
        Box::pin(async move {
            match tokio::task::spawn_blocking(read_windows_power_sync).await {
                Ok(Ok(data)) => ProviderState::Ready { data },
                Ok(Err(reason)) => ProviderState::Unavailable {
                    reason,
                    fix_hint: "Unable to query Windows power status".into(),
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
                    let next = WindowsPowerProvider.snapshot().await;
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

struct WindowsNotificationProvider;

#[cfg(feature = "notifications")]
mod win_notif_impl {
    use super::*;
    use windows::UI::Notifications::Management::{
        UserNotificationListener, UserNotificationListenerAccessStatus,
    };
    use windows::UI::Notifications::NotificationKinds;

    pub fn query_permission_sync() -> PermissionState {
        unsafe {
            let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
        }
        let Ok(listener) = UserNotificationListener::Current() else {
            return PermissionState::Unsupported;
        };
        match listener.GetAccessStatus() {
            Ok(UserNotificationListenerAccessStatus::Allowed) => PermissionState::Granted,
            Ok(UserNotificationListenerAccessStatus::Denied) => PermissionState::Denied,
            _ => PermissionState::NotDetermined,
        }
    }

    pub fn request_permission_sync() -> PermissionState {
        unsafe {
            let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
        }
        let Ok(listener) = UserNotificationListener::Current() else {
            return PermissionState::Unsupported;
        };
        let Ok(op) = listener.RequestAccessAsync() else {
            return PermissionState::Denied;
        };
        match op.get() {
            Ok(UserNotificationListenerAccessStatus::Allowed) => PermissionState::Granted,
            Ok(UserNotificationListenerAccessStatus::Denied) => PermissionState::Denied,
            _ => PermissionState::NotDetermined,
        }
    }

    pub fn read_notifications_sync() -> ProviderState<NotificationSnapshot> {
        unsafe {
            let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
        }
        let Ok(listener) = UserNotificationListener::Current() else {
            return ProviderState::Unsupported {
                reason: "UserNotificationListener requires Windows 10/11 AppContainer/identity"
                    .into(),
            };
        };

        if listener.GetAccessStatus() != Ok(UserNotificationListenerAccessStatus::Allowed) {
            return ProviderState::Unavailable {
                reason: "Windows Notification listener access is not granted".into(),
                fix_hint:
                    "Grant Notification access in Windows Settings -> Privacy -> Notifications"
                        .into(),
                permission: Some(PermissionKind::Notifications),
            };
        }

        let Ok(op) = listener.GetNotificationsAsync(NotificationKinds::Toast) else {
            return ProviderState::Unavailable {
                reason: "Failed to query Windows toast notifications".into(),
                fix_hint: "Verify Windows Notification permissions".into(),
                permission: Some(PermissionKind::Notifications),
            };
        };

        let Ok(list) = op.get() else {
            return ProviderState::Unavailable {
                reason: "Timed out reading Windows notifications".into(),
                fix_hint: "Retry".into(),
                permission: Some(PermissionKind::Notifications),
            };
        };

        let mut items = Vec::new();
        let count = list.Size().unwrap_or(0).min(12);
        for idx in 0..count {
            if let Ok(notif) = list.GetAt(idx) {
                let id = notif
                    .Id()
                    .map(|v| v.to_string())
                    .unwrap_or_else(|_| format!("win-{idx}"));
                let app_name = notif
                    .AppInfo()
                    .and_then(|a| a.DisplayInfo())
                    .and_then(|d| d.DisplayName())
                    .map(|s| s.to_string())
                    .unwrap_or_else(|_| "Windows".into());
                items.push(NotificationItem {
                    id,
                    app_name,
                    title: "Notification".into(),
                    body: String::new(),
                    timestamp_ms: chrono::Utc::now().timestamp_millis(),
                });
            }
        }

        ProviderState::Ready {
            data: NotificationSnapshot { items },
        }
    }
}

impl NotificationProvider for WindowsNotificationProvider {
    fn snapshot(&self) -> ProviderFuture<'_, ProviderState<NotificationSnapshot>> {
        Box::pin(async move {
            #[cfg(feature = "notifications")]
            {
                match tokio::time::timeout(
                    OS_CALL_TIMEOUT,
                    tokio::task::spawn_blocking(win_notif_impl::read_notifications_sync),
                )
                .await
                {
                    Ok(Ok(state)) => state,
                    _ => ProviderState::Unavailable {
                        reason: "Timed out reading Windows notifications".into(),
                        fix_hint: "Retry".into(),
                        permission: Some(PermissionKind::Notifications),
                    },
                }
            }
            #[cfg(not(feature = "notifications"))]
            {
                ProviderState::Unsupported {
                    reason: "Built without `notifications` feature flag".into(),
                }
            }
        })
    }

    fn permission_state(&self) -> ProviderFuture<'_, PermissionState> {
        Box::pin(async move {
            #[cfg(feature = "notifications")]
            {
                tokio::task::spawn_blocking(win_notif_impl::query_permission_sync)
                    .await
                    .unwrap_or(PermissionState::Denied)
            }
            #[cfg(not(feature = "notifications"))]
            {
                PermissionState::Unsupported
            }
        })
    }

    fn request_permission(&self) -> ProviderFuture<'_, PermissionState> {
        Box::pin(async move {
            #[cfg(feature = "notifications")]
            {
                tokio::task::spawn_blocking(win_notif_impl::request_permission_sync)
                    .await
                    .unwrap_or(PermissionState::Denied)
            }
            #[cfg(not(feature = "notifications"))]
            {
                PermissionState::Unsupported
            }
        })
    }

    fn subscribe(
        &self,
        tx: mpsc::Sender<ProviderState<NotificationSnapshot>>,
    ) -> ProviderFuture<'_, Result<(), String>> {
        Box::pin(async move {
            tokio::spawn(async move {
                let mut last: Option<ProviderState<NotificationSnapshot>> = None;
                loop {
                    let next = WindowsNotificationProvider.snapshot().await;
                    if last.as_ref() != Some(&next) {
                        if tx.send(next.clone()).await.is_err() {
                            return;
                        }
                        last = Some(next);
                    }
                    tokio::time::sleep(Duration::from_secs(3)).await;
                }
            });
            Ok(())
        })
    }
}

struct WindowsSystemProvider;

fn read_windows_system_sync() -> SystemSnapshot {
    let mut display_count: u32 = 0;
    let ptr = (&mut display_count as *mut u32) as isize;
    unsafe extern "system" fn count_proc(
        _: HMONITOR,
        _: HDC,
        _: *mut RECT,
        lparam: LPARAM,
    ) -> BOOL {
        let count = &mut *(lparam.0 as *mut u32);
        *count += 1;
        BOOL(1)
    }
    unsafe {
        let _ = EnumDisplayMonitors(HDC::default(), None, Some(count_proc), LPARAM(ptr));
    }

    let fg = unsafe { GetForegroundWindow() };
    let mut frontmost_app = None;
    let mut is_fullscreen_app = false;

    if !fg.0.is_null() {
        let mut buf = [0u16; 256];
        let len = unsafe { GetWindowTextW(fg, &mut buf) };
        if len > 0 {
            frontmost_app = Some(String::from_utf16_lossy(&buf[..len as usize]));
        }

        let mut win_rc = RECT::default();
        if unsafe { GetWindowRect(fg, &mut win_rc).is_ok() } {
            let hmon = unsafe { MonitorFromWindow(fg, MONITOR_DEFAULTTONEAREST) };
            let mut mi = MONITORINFO {
                cbSize: std::mem::size_of::<MONITORINFO>() as u32,
                ..Default::default()
            };
            if unsafe { GetMonitorInfoW(hmon, &mut mi).as_bool() } {
                let mon_rc = mi.rcMonitor;
                is_fullscreen_app = win_rc.left <= mon_rc.left
                    && win_rc.top <= mon_rc.top
                    && win_rc.right >= mon_rc.right
                    && win_rc.bottom >= mon_rc.bottom;
            }
        }
    }

    SystemSnapshot {
        active_display_id: "win-active".into(),
        display_count: display_count.max(1),
        is_fullscreen_app,
        frontmost_app,
        is_awake: true,
    }
}

impl SystemProvider for WindowsSystemProvider {
    fn snapshot(&self, _app: &AppHandle) -> ProviderFuture<'_, ProviderState<SystemSnapshot>> {
        Box::pin(async move {
            match tokio::task::spawn_blocking(read_windows_system_sync).await {
                Ok(data) => ProviderState::Ready { data },
                Err(err) => ProviderState::Unavailable {
                    reason: format!("system query failed: {err}"),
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
            tokio::spawn(async move {
                let mut last: Option<ProviderState<SystemSnapshot>> = None;
                loop {
                    let next = WindowsSystemProvider.snapshot(&app).await;
                    if last.as_ref() != Some(&next) {
                        if tx.send(next.clone()).await.is_err() {
                            return;
                        }
                        last = Some(next);
                    }
                    tokio::time::sleep(SYSTEM_POLL_INTERVAL).await;
                }
            });
            Ok(())
        })
    }
}

struct WindowsHudProvider;

impl HudProvider for WindowsHudProvider {
    fn snapshot(&self) -> ProviderFuture<'_, ProviderState<HudSnapshot>> {
        Box::pin(async move {
            ProviderState::Unsupported {
                reason: "Volume/Brightness HUD replacement is macOS-only".into(),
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
        tx: mpsc::Sender<ProviderState<HudSnapshot>>,
    ) -> ProviderFuture<'_, Result<(), String>> {
        Box::pin(async move {
            let _ = tx.send(self.snapshot().await).await;
            Ok(())
        })
    }
}
