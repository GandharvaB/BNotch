pub mod artwork;
pub mod files_tray;
pub mod hit_test;
pub mod ics;
pub mod logger;
pub mod permissions;
pub mod pipelines;
pub mod platform;
pub mod positioning;
pub mod provider_types;
pub mod providers;
pub mod settings;
pub mod tray;
pub mod types;

use std::fmt::Write as _;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};

use tauri::webview::{PermissionKind as WebviewPermissionKind, PermissionResponse};
use tauri::{AppHandle, Emitter, Manager, State, WebviewUrl, WebviewWindowBuilder};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};

use crate::hit_test::HitTestController;
use crate::platform::{create_backend, PlatformBackend};
use crate::positioning::{
    compute_all_island_layouts, compute_island_layout_with_cursor, WINDOW_HEIGHT, WINDOW_WIDTH,
};
use crate::provider_types::{
    MediaControlCommand, MockDriverAction, PermissionDescriptor, PermissionKind, PermissionState,
    PipelineDefinition, PipelineRunResult, ProviderEnvelope, ProviderEvent, ProviderMode,
    ProviderName, ProviderState, TrayFileItem,
};
use crate::providers::ProviderManager;
use crate::types::{DisplayMode, GlassCapabilities, GlassRegionConfig, IslandLayout, LogicalRect};

const ISLAND_WINDOW_LABEL: &str = "island";
const SETTINGS_WINDOW_LABEL: &str = "settings";

struct AppState {
    backend: Arc<dyn PlatformBackend>,
    hit_test: Arc<HitTestController>,
    layout: Mutex<Option<IslandLayout>>,
    providers: Mutex<Option<Arc<ProviderManager>>>,
    active_shortcut: Mutex<Option<String>>,
}

impl AppState {
    fn provider_manager(&self) -> Result<Arc<ProviderManager>, String> {
        self.providers
            .lock()
            .map_err(|_| "providers lock poisoned".to_string())?
            .clone()
            .ok_or_else(|| "ProviderManager not initialized yet".to_string())
    }
}

#[tauri::command]
fn set_hit_rect(state: State<'_, AppState>, rect: Option<LogicalRect>) {
    static FIRST_HIT_LOGGED: AtomicBool = AtomicBool::new(false);
    if !FIRST_HIT_LOGGED.swap(true, Ordering::Relaxed) {
        logger::log_info("ipc", &format!("first set_hit_rect received: {rect:?}"));
    }
    state.hit_test.set_hit_rect(rect);
}

#[tauri::command]
fn get_island_layout(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<Option<IslandLayout>, String> {
    if let Ok(guard) = state.layout.lock() {
        if guard.is_some() {
            return Ok(guard.clone());
        }
    }
    reposition_island(&app, &state.backend, &state.hit_test, &state.layout)
}

#[tauri::command]
fn get_display_mode(app: AppHandle) -> DisplayMode {
    settings::load_display_mode(&app)
}

#[tauri::command]
fn set_display_mode(
    app: AppHandle,
    state: State<'_, AppState>,
    mode: DisplayMode,
) -> Result<Option<IslandLayout>, String> {
    settings::save_display_mode(&app, mode)?;
    reposition_island(&app, &state.backend, &state.hit_test, &state.layout)
}

#[tauri::command]
fn glass_capabilities(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<GlassCapabilities, String> {
    state.backend.glass_capabilities(&app)
}

#[tauri::command]
fn set_glass_region(
    app: AppHandle,
    state: State<'_, AppState>,
    config: GlassRegionConfig,
) -> Result<(), String> {
    let Some(window) = app.get_webview_window(ISLAND_WINDOW_LABEL) else {
        return Ok(());
    };
    state.backend.set_glass_region(&window, config)
}

#[tauri::command]
async fn get_provider_snapshot(
    state: State<'_, AppState>,
    provider: ProviderName,
) -> Result<ProviderEnvelope, String> {
    let mgr = state.provider_manager()?;
    Ok(mgr.snapshot_envelope(provider).await)
}

#[tauri::command]
async fn set_provider_enabled(
    state: State<'_, AppState>,
    provider: ProviderName,
    enabled: bool,
) -> Result<ProviderEnvelope, String> {
    let mgr = state.provider_manager()?;
    mgr.set_provider_enabled(provider, enabled).await
}

#[tauri::command]
async fn media_control(
    state: State<'_, AppState>,
    command: MediaControlCommand,
) -> Result<(), String> {
    let mgr = state.provider_manager()?;
    mgr.media_control(command).await
}

#[tauri::command]
async fn get_permissions(state: State<'_, AppState>) -> Result<Vec<PermissionDescriptor>, String> {
    let mgr = state.provider_manager()?;
    Ok(mgr.describe_permissions().await)
}

#[tauri::command]
async fn request_permission(
    state: State<'_, AppState>,
    kind: PermissionKind,
) -> Result<PermissionState, String> {
    let mgr = state.provider_manager()?;
    Ok(mgr.request_permission(kind).await)
}

#[tauri::command]
fn open_permission_settings(
    state: State<'_, AppState>,
    kind: PermissionKind,
) -> Result<(), String> {
    let mgr = state.provider_manager()?;
    mgr.open_permission_settings(kind)
}

#[tauri::command]
fn get_camera_permission(state: State<'_, AppState>) -> PermissionState {
    state.backend.camera_permission_state()
}

#[tauri::command]
async fn request_camera_permission(state: State<'_, AppState>) -> Result<PermissionState, String> {
    Ok(state.backend.request_camera_permission().await)
}

#[tauri::command]
fn open_camera_settings(state: State<'_, AppState>) -> Result<(), String> {
    state.backend.open_camera_settings()
}

#[tauri::command]
fn get_calendar_ics_urls(state: State<'_, AppState>) -> Result<Vec<String>, String> {
    let mgr = state.provider_manager()?;
    Ok(mgr.ics_urls())
}

#[tauri::command]
async fn add_calendar_ics_url(
    state: State<'_, AppState>,
    url: String,
) -> Result<Vec<String>, String> {
    let mgr = state.provider_manager()?;
    mgr.add_ics_url(url).await
}

#[tauri::command]
async fn remove_calendar_ics_url(
    state: State<'_, AppState>,
    url: String,
) -> Result<Vec<String>, String> {
    let mgr = state.provider_manager()?;
    mgr.remove_ics_url(url).await
}

#[tauri::command]
fn get_onboarding_completed(app: AppHandle) -> bool {
    settings::load_onboarding_completed(&app)
}

#[tauri::command]
fn set_onboarding_completed(app: AppHandle, completed: bool) -> Result<(), String> {
    settings::save_onboarding_completed(&app, completed)
}

#[tauri::command]
async fn set_provider_mode(state: State<'_, AppState>, mode: ProviderMode) -> Result<(), String> {
    let mgr = state.provider_manager()?;
    mgr.set_mode(mode).await;
    Ok(())
}

#[tauri::command]
async fn mock_dispatch_action(
    state: State<'_, AppState>,
    action: MockDriverAction,
) -> Result<(), String> {
    let mgr = state.provider_manager()?;
    mgr.dispatch_mock_action(action).await
}

pub(crate) fn open_settings_window_inner(app: &AppHandle) -> Result<(), String> {
    if let Some(win) = app.get_webview_window(SETTINGS_WINDOW_LABEL) {
        let _ = win.show();
        let _ = win.unminimize();
        win.set_focus()
            .map_err(|e| format!("failed focusing settings window: {e}"))?;
        return Ok(());
    }

    let win = WebviewWindowBuilder::new(
        app,
        SETTINGS_WINDOW_LABEL,
        WebviewUrl::App("index.html?window=settings".into()),
    )
    .title("BNotch Settings")
    .inner_size(880.0, 620.0)
    .min_inner_size(680.0, 500.0)
    .decorations(true)
    .transparent(false)
    .resizable(true)
    .center()
    .visible(true)
    .build()
    .map_err(|e| format!("failed to build settings window: {e}"))?;
    let _ = win.set_focus();
    Ok(())
}

#[tauri::command]
fn open_settings_window(app: AppHandle) -> Result<(), String> {
    open_settings_window_inner(&app)
}

#[tauri::command]
fn get_v2_settings(app: AppHandle) -> Option<serde_json::Value> {
    settings::load_settings_v2_blob(&app)
}

#[tauri::command]
fn save_v2_settings(
    app: AppHandle,
    state: State<'_, AppState>,
    settings_blob: serde_json::Value,
) -> Result<(), String> {
    settings::save_settings_v2_blob(&app, settings_blob.clone())?;
    if let Some(disp_str) = settings_blob
        .get("general")
        .and_then(|g| g.get("display"))
        .and_then(|d| d.as_str())
    {
        let mode = match disp_str {
            "active" => DisplayMode::Active,
            "all" => DisplayMode::All,
            _ => DisplayMode::Primary,
        };
        let _ = settings::save_display_mode(&app, mode);
        let _ = reposition_island(&app, &state.backend, &state.hit_test, &state.layout);
    }
    let _ = app.emit("bnotch://settings-updated", settings_blob);
    Ok(())
}

#[tauri::command]
fn reset_v2_settings(app: AppHandle, state: State<'_, AppState>) -> Result<(), String> {
    settings::save_settings_v2_blob(&app, serde_json::Value::Null)?;
    let _ = settings::save_display_mode(&app, DisplayMode::Primary);
    let _ = reposition_island(&app, &state.backend, &state.hit_test, &state.layout);
    let _ = app.emit("bnotch://settings-updated", serde_json::Value::Null);
    Ok(())
}

fn register_shortcut_inner(
    app: &AppHandle,
    slot: &Mutex<Option<String>>,
    new_shortcut: &str,
) -> Result<String, String> {
    let trimmed = new_shortcut.trim();
    if trimmed.is_empty() || trimmed.len() > 64 || trimmed.chars().any(char::is_control) {
        return Err("shortcut must be 1..64 printable characters".into());
    }
    let manager = app.global_shortcut();
    let previous = slot.lock().ok().and_then(|g| g.clone());
    if let Some(ref prev) = previous {
        let _ = manager.unregister(prev.as_str());
    }
    if let Err(err) = manager.register(trimmed) {
        if let Some(ref prev) = previous {
            let _ = manager.register(prev.as_str());
        }
        return Err(format!(
            "failed to register global shortcut \"{trimmed}\": {err}"
        ));
    }
    if let Ok(mut guard) = slot.lock() {
        *guard = Some(trimmed.to_string());
    }
    settings::save_global_shortcut(app, trimmed)?;
    Ok(trimmed.to_string())
}

#[tauri::command]
fn get_global_shortcut(app: AppHandle) -> String {
    settings::load_global_shortcut(&app)
}

#[tauri::command]
fn set_global_shortcut(
    app: AppHandle,
    state: State<'_, AppState>,
    shortcut: String,
) -> Result<String, String> {
    register_shortcut_inner(&app, &state.active_shortcut, &shortcut)
}

#[tauri::command]
fn set_keyboard_focus_allowed(
    app: AppHandle,
    state: State<'_, AppState>,
    allowed: bool,
) -> Result<(), String> {
    let Some(window) = app.get_webview_window(ISLAND_WINDOW_LABEL) else {
        return Ok(());
    };
    state.backend.set_keyboard_focus_allowed(&window, allowed)
}

#[tauri::command]
async fn set_calendar_window_range(
    state: State<'_, AppState>,
    days_behind: i64,
    days_ahead: i64,
) -> Result<(), String> {
    let mgr = state.provider_manager()?;
    mgr.set_calendar_range(days_behind, days_ahead).await
}

#[tauri::command]
fn get_tray_files(app: AppHandle) -> Vec<TrayFileItem> {
    settings::load_tray_files(&app)
}

#[tauri::command]
fn save_tray_files(app: AppHandle, items: Vec<TrayFileItem>) -> Result<(), String> {
    let validated = files_tray::validate_tray_items(items)?;
    settings::save_tray_files(&app, &validated)
}

#[tauri::command]
fn ingest_dropped_paths(
    app: AppHandle,
    state: State<'_, AppState>,
    paths: Vec<String>,
    copy_into_tray: bool,
) -> Result<Vec<TrayFileItem>, String> {
    files_tray::ingest_dropped_paths(&app, &*state.backend, &paths, copy_into_tray)
}

#[tauri::command]
fn refresh_tray_files(
    app: AppHandle,
    state: State<'_, AppState>,
    items: Vec<TrayFileItem>,
) -> Result<Vec<TrayFileItem>, String> {
    let refreshed = files_tray::refresh_tray_items(&*state.backend, items);
    settings::save_tray_files(&app, &refreshed)?;
    Ok(refreshed)
}

#[tauri::command]
fn start_file_drag(
    app: AppHandle,
    state: State<'_, AppState>,
    paths: Vec<String>,
) -> Result<(), String> {
    let Some(window) = app.get_webview_window(ISLAND_WINDOW_LABEL) else {
        return Err("island window unavailable".into());
    };
    let mut validated = Vec::with_capacity(paths.len());
    for p in paths {
        validated.push(files_tray::sanitize_raw_path(&p)?);
    }
    state.backend.start_native_file_drag(&window, &validated)
}

#[tauri::command]
fn reveal_tray_file(state: State<'_, AppState>, path: String) -> Result<(), String> {
    let clean: PathBuf = files_tray::sanitize_raw_path(&path)?;
    state.backend.reveal_in_file_manager(&clean)
}

#[tauri::command]
fn get_default_pipelines() -> Vec<PipelineDefinition> {
    pipelines::default_built_in_pipelines()
}

#[tauri::command]
fn execute_pipeline(
    state: State<'_, AppState>,
    pipeline: PipelineDefinition,
    paths: Vec<String>,
) -> Result<PipelineRunResult, String> {
    pipelines::execute_pipeline(&*state.backend, &pipeline, &paths)
}

fn format_provider_status<T: ts_rs::TS>(state: &ProviderState<T>) -> String {
    match state {
        ProviderState::Ready { .. } => "ready".into(),
        ProviderState::Disabled => "disabled".into(),
        ProviderState::Unavailable { reason, .. } => {
            format!("unavailable ({})", logger::redact_home_path(reason))
        }
        ProviderState::Unsupported { reason } => {
            format!("unsupported ({})", logger::redact_home_path(reason))
        }
    }
}

/// Generates a local-only, path-redacted diagnostics summary. Sends zero network traffic.
#[tauri::command]
async fn get_diagnostics_report(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<String, String> {
    let mut out = String::new();
    let _ = writeln!(out, "# BNotch Diagnostics Report (Local Only)");
    let _ = writeln!(
        out,
        "Privacy notice: generated locally on this machine; nothing is transmitted over the network."
    );
    let _ = writeln!(out, "Version: {}", env!("CARGO_PKG_VERSION"));
    let _ = writeln!(out, "Developer: Developed by \"BELLI\"");
    let _ = writeln!(
        out,
        "Target OS / Arch: {} / {}",
        std::env::consts::OS,
        std::env::consts::ARCH
    );

    match state.backend.displays(&app) {
        Ok(displays) => {
            let _ = writeln!(out, "Displays detected: {}", displays.len());
            for d in &displays {
                let has_notch = d.safe_area_top > 0.0 || d.aux_top_left.is_some();
                let _ = writeln!(
                    out,
                    "  - {} ({}x{} px, scale {:.2}, notch={}, primary={})",
                    d.id, d.bounds.width, d.bounds.height, d.scale_factor, has_notch, d.is_primary
                );
            }
        }
        Err(err) => {
            let _ = writeln!(out, "Displays error: {}", logger::redact_home_path(&err));
        }
    }

    match state.backend.glass_capabilities(&app) {
        Ok(caps) => {
            let _ = writeln!(
                out,
                "Glass: tier={:?}, native={}, os={}, reduce_motion={}, reduce_transparency={}, increase_contrast={}",
                caps.tier,
                caps.native,
                caps.os,
                caps.reduce_motion,
                caps.reduce_transparency,
                caps.increase_contrast
            );
        }
        Err(err) => {
            let _ = writeln!(
                out,
                "Glass capabilities error: {}",
                logger::redact_home_path(&err)
            );
        }
    }

    if let Ok(mgr) = state.provider_manager() {
        let _ = writeln!(out, "Providers:");
        for name in [
            ProviderName::Media,
            ProviderName::Calendar,
            ProviderName::Power,
            ProviderName::Notifications,
            ProviderName::System,
            ProviderName::Hud,
        ] {
            let env = mgr.snapshot_envelope(name).await;
            let status = match &env.event {
                ProviderEvent::Media(s) => format_provider_status(s),
                ProviderEvent::Calendar(s) => format_provider_status(s),
                ProviderEvent::Power(s) => format_provider_status(s),
                ProviderEvent::Notifications(s) => format_provider_status(s),
                ProviderEvent::System(s) => format_provider_status(s),
                ProviderEvent::Hud(s) => format_provider_status(s),
            };
            let _ = writeln!(out, "  - {:?}: {}", name, status);
        }
    }

    let logs = logger::read_recent_redacted_lines(60);
    let _ = writeln!(out, "Recent local logs ({} line(s)):", logs.len());
    for line in logs {
        let _ = writeln!(out, "  {line}");
    }

    Ok(out)
}

fn sync_secondary_display_windows(
    app: &AppHandle,
    backend: &Arc<dyn PlatformBackend>,
    layouts: &[IslandLayout],
    mode: DisplayMode,
) {
    let secondary_count = if mode == DisplayMode::All && layouts.len() > 1 {
        layouts.len() - 1
    } else {
        0
    };

    for idx in 1..=8 {
        let label = format!("island-display-{idx}");
        let sec_opt = if idx <= secondary_count {
            layouts.get(idx)
        } else {
            None
        };
        let Some(sec_layout) = sec_opt else {
            if let Some(existing) = app.get_webview_window(&label) {
                let _ = existing.close();
            }
            continue;
        };
        let win = if let Some(existing) = app.get_webview_window(&label) {
            existing
        } else {
            let url = format!("index.html?displayId={}", sec_layout.display_id);
            match WebviewWindowBuilder::new(app, &label, WebviewUrl::App(url.into()))
                .title("BNotch")
                .inner_size(WINDOW_WIDTH, WINDOW_HEIGHT)
                .resizable(false)
                .decorations(false)
                .transparent(true)
                .always_on_top(true)
                .shadow(false)
                .skip_taskbar(true)
                .visible(true)
                .build()
            {
                Ok(created) => {
                    let _ = backend.configure_island_window(&created);
                    let _ = created.set_ignore_cursor_events(true);
                    let _ = backend.reapply_styles_after_cursor_toggle(&created);
                    created
                }
                Err(_) => continue,
            }
        };
        let _ = backend.set_window_frame(&win, sec_layout.window_bounds);
        let _ = win.emit("island://layout", sec_layout);
    }
}

fn reposition_island(
    app: &AppHandle,
    backend: &Arc<dyn PlatformBackend>,
    hit_test: &Arc<HitTestController>,
    layout_slot: &Mutex<Option<IslandLayout>>,
) -> Result<Option<IslandLayout>, String> {
    let displays = backend.displays(app)?;
    let mode = settings::load_display_mode(app);
    let cursor = backend.cursor_position();
    let Some(layout) = compute_island_layout_with_cursor(&displays, mode, cursor) else {
        return Ok(None);
    };

    if let Some(window) = app.get_webview_window(ISLAND_WINDOW_LABEL) {
        backend.set_window_frame(&window, layout.window_bounds)?;
    }

    hit_test.set_window_bounds(layout.window_bounds);
    if let Ok(mut guard) = layout_slot.lock() {
        *guard = Some(layout.clone());
    }
    let _ = app.emit("island://layout", &layout);

    let all_layouts = compute_all_island_layouts(&displays);
    sync_secondary_display_windows(app, backend, &all_layouts, mode);

    Ok(Some(layout))
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let backend = create_backend();
    let initial_bounds = LogicalRect::new(0.0, 0.0, WINDOW_WIDTH, WINDOW_HEIGHT);
    let hit_test = HitTestController::new(initial_bounds, backend.clone());
    let shortcut_hit_test = hit_test.clone();

    let ready_ran = AtomicBool::new(false);
    let builder_res = tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            logger::log_info(
                "single_instance",
                "second BNotch launch detected; surfacing active island",
            );
            let st = app.state::<AppState>();
            st.hit_test.set_visible(true);
            let _ = app.emit("island://visibility", true);
            let _ = app.emit("island://toggle-hotkey", ());
            if let Some(settings_win) = app.get_webview_window(SETTINGS_WINDOW_LABEL) {
                let _ = settings_win.show();
                let _ = settings_win.unminimize();
                let _ = settings_win.set_focus();
            }
        }))
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_store::Builder::new().build())
        .plugin(tauri_plugin_autostart::Builder::new().build())
        .plugin(tauri_plugin_dialog::init())
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(move |app, _shortcut, event| {
                    if event.state == ShortcutState::Pressed {
                        if !shortcut_hit_test.is_visible() {
                            shortcut_hit_test.set_visible(true);
                            let _ = app.emit("island://visibility", true);
                        }
                        let _ = app.emit("island://toggle-hotkey", ());
                    }
                })
                .build(),
        )
        .on_permission_request(|webview, kind| {
            let label = webview.label();
            let is_island = label == ISLAND_WINDOW_LABEL || label.starts_with("island-display-");
            if is_island && kind == WebviewPermissionKind::Camera {
                PermissionResponse::Allow
            } else {
                PermissionResponse::Default
            }
        })
        .manage(AppState {
            backend: backend.clone(),
            hit_test: hit_test.clone(),
            layout: Mutex::new(None),
            providers: Mutex::new(None),
            active_shortcut: Mutex::new(None),
        })
        .invoke_handler(tauri::generate_handler![
            set_hit_rect,
            get_island_layout,
            get_display_mode,
            set_display_mode,
            glass_capabilities,
            set_glass_region,
            get_provider_snapshot,
            set_provider_enabled,
            media_control,
            get_permissions,
            request_permission,
            open_permission_settings,
            get_camera_permission,
            request_camera_permission,
            open_camera_settings,
            get_calendar_ics_urls,
            add_calendar_ics_url,
            remove_calendar_ics_url,
            get_onboarding_completed,
            set_onboarding_completed,
            set_provider_mode,
            mock_dispatch_action,
            open_settings_window,
            get_v2_settings,
            save_v2_settings,
            reset_v2_settings,
            get_global_shortcut,
            set_global_shortcut,
            set_keyboard_focus_allowed,
            set_calendar_window_range,
            get_tray_files,
            save_tray_files,
            ingest_dropped_paths,
            refresh_tray_files,
            start_file_drag,
            reveal_tray_file,
            get_default_pipelines,
            execute_pipeline,
            get_diagnostics_report,
        ])
        .setup(move |app| {
            let handle = app.handle().clone();

            if let Ok(app_data_dir) = handle.path().app_data_dir() {
                if let Err(err) = logger::init_log_dir(&app_data_dir) {
                    eprintln!("BNotch log init failed: {err}");
                } else {
                    logger::log_info(
                        "startup",
                        &format!("BNotch v{} starting", env!("CARGO_PKG_VERSION")),
                    );
                }
            }
            settings::recover_settings_store_if_corrupt(&handle);

            backend.init_app_policy().map_err(std::io::Error::other)?;

            let window = app
                .get_webview_window(ISLAND_WINDOW_LABEL)
                .ok_or_else(|| std::io::Error::other("island window not found"))?;

            backend
                .configure_island_window(&window)
                .map_err(std::io::Error::other)?;

            let state = app.state::<AppState>();
            reposition_island(&handle, &state.backend, &state.hit_test, &state.layout)
                .map_err(std::io::Error::other)?;

            let saved_shortcut = settings::load_global_shortcut(&handle);
            if let Err(err) =
                register_shortcut_inner(&handle, &state.active_shortcut, &saved_shortcut)
            {
                logger::log_warn(
                    "shortcut",
                    &format!("failed registering startup global shortcut: {err}"),
                );
            }

            let provider_mgr = ProviderManager::new(handle.clone(), backend.clone());
            if let Ok(mut slot) = state.providers.lock() {
                *slot = Some(provider_mgr.clone());
            }
            provider_mgr.start();

            hit_test.start(window).map_err(std::io::Error::other)?;
            tray::setup_tray(&handle, hit_test.clone()).map_err(std::io::Error::other)?;

            let repo_app = handle.clone();
            let repo_backend = backend.clone();
            let repo_hit_test = hit_test.clone();
            let on_reposition = Arc::new(move || {
                let st = repo_app.state::<AppState>();
                let _ = reposition_island(&repo_app, &repo_backend, &repo_hit_test, &st.layout);
            });

            let wake_hit_test = hit_test.clone();
            let on_cursor_wake = Arc::new(move || {
                wake_hit_test.wake();
            });

            let a11y_app = handle.clone();
            let a11y_backend = backend.clone();
            let on_accessibility_change = Arc::new(move || {
                if let Ok(caps) = a11y_backend.glass_capabilities(&a11y_app) {
                    let _ = a11y_app.emit("island://glass-capabilities", &caps);
                }
            });

            backend
                .start_event_watchers(
                    handle,
                    on_reposition,
                    on_cursor_wake,
                    on_accessibility_change,
                )
                .map_err(std::io::Error::other)?;

            Ok(())
        })
        .build(tauri::generate_context!());

    match builder_res {
        Ok(app) => {
            app.run(move |app_handle, event| {
                if let tauri::RunEvent::Ready = event {
                    if !ready_ran.swap(true, Ordering::SeqCst) {
                        let st = app_handle.state::<AppState>();
                        let _ = st.backend.on_app_ready(app_handle);
                        let _ =
                            reposition_island(app_handle, &st.backend, &st.hit_test, &st.layout);
                    }
                }
            });
        }
        Err(err) => {
            // Log cleanly at application exit boundary instead of panicking.
            let msg = format!("error while running BNotch: {err}");
            logger::log_error("tauri", &msg);
            eprintln!("{msg}");
        }
    }
}
