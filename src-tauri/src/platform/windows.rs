use std::ffi::c_void;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;

use tauri::window::{Effect, EffectsBuilder};
use tauri::{AppHandle, WebviewWindow};
use windows::core::{s, w, PCWSTR};
use windows::Win32::Foundation::{BOOL, HWND, LPARAM, LRESULT, POINT, RECT, WPARAM};
use windows::Win32::Graphics::Gdi::{
    CreateRoundRectRgn, DeleteObject, EnumDisplayMonitors, GetMonitorInfoW, MonitorFromPoint, HDC,
    HMONITOR, HRGN, MONITORINFOEXW, MONITORINFOF_PRIMARY, MONITOR_DEFAULTTOPRIMARY,
};
use windows::Win32::System::LibraryLoader::{GetModuleHandleW, GetProcAddress};
use windows::Win32::System::Registry::{RegGetValueW, HKEY_CURRENT_USER, RRF_RT_REG_DWORD};
use windows::Win32::System::SystemInformation::OSVERSIONINFOW;
use windows::Win32::UI::Accessibility::{HCF_HIGHCONTRASTON, HIGHCONTRASTW};
use windows::Win32::UI::HiDpi::{GetDpiForMonitor, MDT_EFFECTIVE_DPI};
use windows::Win32::UI::WindowsAndMessaging::{
    CreateWindowExW, DefWindowProcW, DispatchMessageW, GetCursorPos, GetMessageW,
    GetWindowLongPtrW, RegisterClassW, SetWindowLongPtrW, SetWindowPos, SetWindowRgn,
    SystemParametersInfoW, TranslateMessage, GWLP_USERDATA, GWL_EXSTYLE, HWND_MESSAGE,
    HWND_TOPMOST, MSG, PBT_APMRESUMEAUTOMATIC, PBT_APMRESUMESUSPEND, SPI_GETCLIENTAREAANIMATION,
    SPI_GETHIGHCONTRAST, SWP_FRAMECHANGED, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE, SWP_NOZORDER,
    SYSTEM_PARAMETERS_INFO_UPDATE_FLAGS, WM_DISPLAYCHANGE, WM_DPICHANGED, WM_POWERBROADCAST,
    WM_SETTINGCHANGE, WM_SYSCOLORCHANGE, WM_THEMECHANGED, WNDCLASSW, WS_EX_APPWINDOW,
    WS_EX_NOACTIVATE, WS_EX_TOOLWINDOW,
};

use crate::platform::{
    AccessibilityCallback, CursorWakeCallback, PlatformBackend, RepositionCallback,
};
use crate::types::{
    DisplayInfo, GlassCapabilities, GlassRegionConfig, GlassTier, LogicalPoint, LogicalRect,
};

const DEFAULT_DPI: f64 = 96.0;
const WIN11_BUILD_THRESHOLD: u32 = 22000;

struct EventCallbacks {
    on_reposition: RepositionCallback,
    on_accessibility_change: AccessibilityCallback,
}

pub struct WindowsBackend {
    acrylic_active: AtomicBool,
}

impl WindowsBackend {
    pub fn new() -> Self {
        Self {
            acrylic_active: AtomicBool::new(false),
        }
    }
}

fn hwnd_from_window(window: &WebviewWindow) -> Result<HWND, String> {
    let raw = window
        .hwnd()
        .map_err(|e| format!("failed to get HWND: {e}"))?;
    Ok(HWND(raw.0))
}

fn apply_island_ex_styles(hwnd: HWND, force_frame_changed: bool) {
    unsafe {
        let current = GetWindowLongPtrW(hwnd, GWL_EXSTYLE) as u32;
        let updated = (current & !WS_EX_APPWINDOW.0) | WS_EX_TOOLWINDOW.0 | WS_EX_NOACTIVATE.0;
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
            return (hc.dwFlags & HCF_HIGHCONTRASTON) != 0;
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
        if event == PBT_APMRESUMEAUTOMATIC || event == PBT_APMRESUMESUSPEND {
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
        apply_island_ex_styles(hwnd, false);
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
                Some(tauri::window::Color(16, 18, 24, 150))
            } else {
                Some(tauri::window::Color(242, 246, 252, 160))
            };
            let _ = window.set_effects(Some(
                EffectsBuilder::new()
                    .effect(Effect::Acrylic)
                    .color(tint.unwrap())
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
}
