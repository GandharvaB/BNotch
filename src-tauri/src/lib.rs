pub mod hit_test;
pub mod platform;
pub mod positioning;
pub mod settings;
pub mod tray;
pub mod types;

use std::sync::{Arc, Mutex};

use tauri::{AppHandle, Emitter, Manager, State};

use crate::hit_test::HitTestController;
use crate::platform::{create_backend, PlatformBackend};
use crate::positioning::{compute_island_layout, WINDOW_HEIGHT, WINDOW_WIDTH};
use crate::types::{DisplayMode, IslandLayout, LogicalRect};

const ISLAND_WINDOW_LABEL: &str = "island";

struct AppState {
    backend: Arc<dyn PlatformBackend>,
    hit_test: Arc<HitTestController>,
    layout: Mutex<Option<IslandLayout>>,
}

#[tauri::command]
fn set_hit_rect(state: State<'_, AppState>, rect: Option<LogicalRect>) {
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

fn reposition_island(
    app: &AppHandle,
    backend: &Arc<dyn PlatformBackend>,
    hit_test: &Arc<HitTestController>,
    layout_slot: &Mutex<Option<IslandLayout>>,
) -> Result<Option<IslandLayout>, String> {
    let displays = backend.displays(app)?;
    let mode = settings::load_display_mode(app);
    let Some(layout) = compute_island_layout(&displays, mode) else {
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
    Ok(Some(layout))
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let backend = create_backend();
    let initial_bounds = LogicalRect::new(0.0, 0.0, WINDOW_WIDTH, WINDOW_HEIGHT);
    let hit_test = HitTestController::new(initial_bounds, backend.clone());

    tauri::Builder::default()
        .plugin(tauri_plugin_store::Builder::new().build())
        .plugin(tauri_plugin_autostart::Builder::new().build())
        .manage(AppState {
            backend: backend.clone(),
            hit_test: hit_test.clone(),
            layout: Mutex::new(None),
        })
        .invoke_handler(tauri::generate_handler![
            set_hit_rect,
            get_island_layout,
            get_display_mode,
            set_display_mode,
        ])
        .setup(move |app| {
            let handle = app.handle().clone();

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

            backend
                .start_event_watchers(handle, on_reposition, on_cursor_wake)
                .map_err(std::io::Error::other)?;

            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running BNotch");
}
