use std::collections::HashMap;

use tauri::AppHandle;
use tauri_plugin_store::StoreExt;

use crate::provider_types::{ProviderName, TrayFileItem};
use crate::types::DisplayMode;

const SETTINGS_STORE_FILE: &str = "settings.json";
const DISPLAY_SETTING_KEY: &str = "display";
const ENABLED_PROVIDERS_KEY: &str = "enabled_providers";
const CALENDAR_ICS_URLS_KEY: &str = "calendar_ics_urls";
const ONBOARDING_COMPLETED_KEY: &str = "onboarding_completed";
const SETTINGS_V2_KEY: &str = "settings_v2";
const TRAY_FILES_KEY: &str = "tray_files";
const CALENDAR_RANGE_KEY: &str = "calendar_range";
const GLOBAL_SHORTCUT_KEY: &str = "global_shortcut";
pub const DEFAULT_GLOBAL_SHORTCUT: &str = "CommandOrControl+Shift+B";

pub fn default_provider_enabled_map() -> HashMap<ProviderName, bool> {
    let mut map = HashMap::new();
    map.insert(ProviderName::Media, true);
    map.insert(ProviderName::Power, true);
    map.insert(ProviderName::System, true);
    // Permission-gated providers NEVER auto-enable or prompt on first run.
    map.insert(ProviderName::Calendar, false);
    map.insert(ProviderName::Notifications, false);
    map.insert(ProviderName::Hud, false);
    map
}

/// Reads the persisted `display` setting (`primary` | `active` | `all`),
/// defaulting to `DisplayMode::Primary` if missing or invalid.
pub fn load_display_mode(app: &AppHandle) -> DisplayMode {
    let Ok(store) = app.store(SETTINGS_STORE_FILE) else {
        return DisplayMode::Primary;
    };

    let Some(value) = store.get(DISPLAY_SETTING_KEY) else {
        store.set(
            DISPLAY_SETTING_KEY,
            serde_json::to_value(DisplayMode::Primary).unwrap_or_default(),
        );
        let _ = store.save();
        return DisplayMode::Primary;
    };

    serde_json::from_value::<DisplayMode>(value).unwrap_or(DisplayMode::Primary)
}

/// Persists the `display` setting (`primary` | `active` | `all`).
pub fn save_display_mode(app: &AppHandle, mode: DisplayMode) -> Result<(), String> {
    let store = app
        .store(SETTINGS_STORE_FILE)
        .map_err(|e| format!("failed to open settings store: {e}"))?;
    let val =
        serde_json::to_value(mode).map_err(|e| format!("failed to serialize display mode: {e}"))?;
    store.set(DISPLAY_SETTING_KEY, val);
    store
        .save()
        .map_err(|e| format!("failed to save settings store: {e}"))?;
    Ok(())
}

pub fn load_enabled_providers(app: &AppHandle) -> HashMap<ProviderName, bool> {
    let mut base = default_provider_enabled_map();
    let Ok(store) = app.store(SETTINGS_STORE_FILE) else {
        return base;
    };
    let Some(value) = store.get(ENABLED_PROVIDERS_KEY) else {
        return base;
    };
    if let Ok(saved) = serde_json::from_value::<HashMap<ProviderName, bool>>(value) {
        for (k, v) in saved {
            base.insert(k, v);
        }
    }
    base
}

pub fn save_enabled_providers(
    app: &AppHandle,
    map: &HashMap<ProviderName, bool>,
) -> Result<(), String> {
    let store = app
        .store(SETTINGS_STORE_FILE)
        .map_err(|e| format!("failed to open settings store: {e}"))?;
    let val = serde_json::to_value(map)
        .map_err(|e| format!("failed to serialize provider toggles: {e}"))?;
    store.set(ENABLED_PROVIDERS_KEY, val);
    store
        .save()
        .map_err(|e| format!("failed to save settings store: {e}"))?;
    Ok(())
}

pub fn load_ics_urls(app: &AppHandle) -> Vec<String> {
    let Ok(store) = app.store(SETTINGS_STORE_FILE) else {
        return Vec::new();
    };
    let Some(value) = store.get(CALENDAR_ICS_URLS_KEY) else {
        return Vec::new();
    };
    serde_json::from_value::<Vec<String>>(value).unwrap_or_default()
}

pub fn save_ics_urls(app: &AppHandle, urls: &[String]) -> Result<(), String> {
    let store = app
        .store(SETTINGS_STORE_FILE)
        .map_err(|e| format!("failed to open settings store: {e}"))?;
    let val = serde_json::to_value(urls)
        .map_err(|e| format!("failed to serialize ICS URLs: {e}"))?;
    store.set(CALENDAR_ICS_URLS_KEY, val);
    store
        .save()
        .map_err(|e| format!("failed to save settings store: {e}"))?;
    Ok(())
}

pub fn load_onboarding_completed(app: &AppHandle) -> bool {
    let Ok(store) = app.store(SETTINGS_STORE_FILE) else {
        return false;
    };
    store
        .get(ONBOARDING_COMPLETED_KEY)
        .and_then(|v| v.as_bool())
        .unwrap_or(false)
}

pub fn save_onboarding_completed(app: &AppHandle, completed: bool) -> Result<(), String> {
    let store = app
        .store(SETTINGS_STORE_FILE)
        .map_err(|e| format!("failed to open settings store: {e}"))?;
    store.set(ONBOARDING_COMPLETED_KEY, serde_json::Value::Bool(completed));
    store
        .save()
        .map_err(|e| format!("failed to save settings store: {e}"))?;
    Ok(())
}

pub fn load_settings_v2_blob(app: &AppHandle) -> Option<serde_json::Value> {
    let store = app.store(SETTINGS_STORE_FILE).ok()?;
    store.get(SETTINGS_V2_KEY)
}

pub fn save_settings_v2_blob(app: &AppHandle, blob: serde_json::Value) -> Result<(), String> {
    let store = app
        .store(SETTINGS_STORE_FILE)
        .map_err(|e| format!("failed to open settings store: {e}"))?;
    store.set(SETTINGS_V2_KEY, blob);
    store
        .save()
        .map_err(|e| format!("failed to save settings store: {e}"))?;
    Ok(())
}

pub fn load_tray_files(app: &AppHandle) -> Vec<TrayFileItem> {
    let Ok(store) = app.store(SETTINGS_STORE_FILE) else {
        return Vec::new();
    };
    store
        .get(TRAY_FILES_KEY)
        .and_then(|v| serde_json::from_value::<Vec<TrayFileItem>>(v).ok())
        .unwrap_or_default()
}

pub fn save_tray_files(app: &AppHandle, items: &[TrayFileItem]) -> Result<(), String> {
    let store = app
        .store(SETTINGS_STORE_FILE)
        .map_err(|e| format!("failed to open settings store: {e}"))?;
    let val = serde_json::to_value(items)
        .map_err(|e| format!("failed to serialize tray files: {e}"))?;
    store.set(TRAY_FILES_KEY, val);
    store
        .save()
        .map_err(|e| format!("failed to save tray files: {e}"))?;
    Ok(())
}

pub fn load_calendar_range(app: &AppHandle) -> (i64, i64) {
    let Ok(store) = app.store(SETTINGS_STORE_FILE) else {
        return (0, 3);
    };
    store
        .get(CALENDAR_RANGE_KEY)
        .and_then(|v| serde_json::from_value::<(i64, i64)>(v).ok())
        .unwrap_or((0, 3))
}

pub fn save_calendar_range(
    app: &AppHandle,
    days_behind: i64,
    days_ahead: i64,
) -> Result<(), String> {
    let behind = days_behind.clamp(0, 7);
    let ahead = days_ahead.clamp(1, 30);
    let store = app
        .store(SETTINGS_STORE_FILE)
        .map_err(|e| format!("failed to open settings store: {e}"))?;
    let val = serde_json::to_value((behind, ahead))
        .map_err(|e| format!("failed to serialize calendar range: {e}"))?;
    store.set(CALENDAR_RANGE_KEY, val);
    store
        .save()
        .map_err(|e| format!("failed to save calendar range: {e}"))?;
    Ok(())
}

pub fn load_global_shortcut(app: &AppHandle) -> String {
    let Ok(store) = app.store(SETTINGS_STORE_FILE) else {
        return DEFAULT_GLOBAL_SHORTCUT.to_string();
    };
    store
        .get(GLOBAL_SHORTCUT_KEY)
        .and_then(|v| v.as_str().map(|s| s.to_string()))
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| DEFAULT_GLOBAL_SHORTCUT.to_string())
}

pub fn save_global_shortcut(app: &AppHandle, shortcut: &str) -> Result<(), String> {
    let store = app
        .store(SETTINGS_STORE_FILE)
        .map_err(|e| format!("failed to open settings store: {e}"))?;
    store.set(
        GLOBAL_SHORTCUT_KEY,
        serde_json::Value::String(shortcut.trim().to_string()),
    );
    store
        .save()
        .map_err(|e| format!("failed to save global shortcut: {e}"))?;
    Ok(())
}
