use std::sync::Arc;

use tauri::menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::TrayIconBuilder;
use tauri::{AppHandle, Emitter};
use tauri_plugin_autostart::ManagerExt as AutostartExt;

use crate::hit_test::HitTestController;

const MENU_TOGGLE_ID: &str = "toggle_visibility";
const MENU_SETTINGS_ID: &str = "settings_stub";
const MENU_AUTOSTART_ID: &str = "launch_at_login";
const MENU_CREDIT_ID: &str = "developed_by";
const MENU_QUIT_ID: &str = "quit";

pub fn setup_tray(app: &AppHandle, hit_test: Arc<HitTestController>) -> Result<(), String> {
    let toggle_item = MenuItem::with_id(app, MENU_TOGGLE_ID, "Hide BNotch", true, None::<&str>)
        .map_err(|e| format!("failed to create toggle menu item: {e}"))?;

    let settings_item = MenuItem::with_id(app, MENU_SETTINGS_ID, "Settings...", true, None::<&str>)
        .map_err(|e| format!("failed to create settings menu item: {e}"))?;

    let autostart_enabled = app.autolaunch().is_enabled().unwrap_or(false);
    let autostart_item = CheckMenuItem::with_id(
        app,
        MENU_AUTOSTART_ID,
        "Launch at login",
        true,
        autostart_enabled,
        None::<&str>,
    )
    .map_err(|e| format!("failed to create autostart menu item: {e}"))?;

    let separator = PredefinedMenuItem::separator(app)
        .map_err(|e| format!("failed to create separator: {e}"))?;

    let credit_item = MenuItem::with_id(
        app,
        MENU_CREDIT_ID,
        "Developed by \"BELLI\"",
        false,
        None::<&str>,
    )
    .map_err(|e| format!("failed to create credit menu item: {e}"))?;

    let quit_item = MenuItem::with_id(app, MENU_QUIT_ID, "Quit BNotch", true, None::<&str>)
        .map_err(|e| format!("failed to create quit menu item: {e}"))?;

    let menu = Menu::with_items(
        app,
        &[
            &toggle_item,
            &settings_item,
            &autostart_item,
            &separator,
            &credit_item,
            &quit_item,
        ],
    )
    .map_err(|e| format!("failed to create tray menu: {e}"))?;

    let icon = app
        .default_window_icon()
        .cloned()
        .ok_or_else(|| "missing default window icon for tray".to_string())?;

    let toggle_item_handle = toggle_item.clone();
    let autostart_item_handle = autostart_item.clone();

    TrayIconBuilder::with_id("bnotch-tray")
        .icon(icon)
        .tooltip("BNotch · Developed by \"BELLI\"")
        .menu(&menu)
        .show_menu_on_left_click(true)
        .on_menu_event(move |app, event| match event.id().as_ref() {
            MENU_TOGGLE_ID => {
                // Never hide or resize the native window; collapsed means transparent + click-through.
                let next_visible = !hit_test.is_visible();
                hit_test.set_visible(next_visible);
                let label = if next_visible {
                    "Hide BNotch"
                } else {
                    "Show BNotch"
                };
                let _ = toggle_item_handle.set_text(label);
                let _ = app.emit("island://visibility", next_visible);
            }
            MENU_SETTINGS_ID => {
                let _ = crate::open_settings_window_inner(app);
                let _ = app.emit("island://open-settings", ());
                let _ = app.emit("island://settings-stub", ());
            }
            MENU_AUTOSTART_ID => {
                let launcher = app.autolaunch();
                let currently_enabled = launcher.is_enabled().unwrap_or(false);
                let res = if currently_enabled {
                    launcher.disable()
                } else {
                    launcher.enable()
                };
                if res.is_ok() {
                    let updated = !currently_enabled;
                    let _ = autostart_item_handle.set_checked(updated);
                }
            }
            MENU_QUIT_ID => {
                app.exit(0);
            }
            _ => {}
        })
        .build(app)
        .map_err(|e| format!("failed to build tray icon: {e}"))?;

    Ok(())
}
