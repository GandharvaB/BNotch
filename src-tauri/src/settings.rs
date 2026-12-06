use std::collections::HashMap;
use std::fs::{self, File};
use std::io::Write;
use std::path::{Path, PathBuf};

use tauri::{AppHandle, Manager};
use tauri_plugin_store::StoreExt;

use crate::logger;
use crate::provider_types::{ProviderName, TrayFileItem};
use crate::types::DisplayMode;

const SETTINGS_STORE_FILE: &str = "settings.json";
const SETTINGS_V2_BACKUP_FILE: &str = "settings.v2.json";
const MAX_SETTINGS_V2_BYTES: usize = 512 * 1024;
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

pub fn atomic_write_json<T: serde::Serialize>(target_path: &Path, value: &T) -> Result<(), String> {
    let parent = target_path
        .parent()
        .ok_or_else(|| "invalid target directory".to_string())?;
    fs::create_dir_all(parent).map_err(|e| format!("failed to create settings dir: {e}"))?;

    let payload = serde_json::to_vec_pretty(value)
        .map_err(|e| format!("failed to serialize JSON settings: {e}"))?;

    let file_name = target_path
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("settings.json");
    let tmp_path = parent.join(format!("{file_name}.tmp"));
    let bak_path = parent.join(format!("{file_name}.bak"));

    if let Ok(existing) = fs::read(target_path) {
        if serde_json::from_slice::<serde_json::Value>(&existing).is_ok() {
            let bak_tmp = parent.join(format!("{file_name}.bak.tmp"));
            if let Ok(mut bf) = File::create(&bak_tmp) {
                if bf.write_all(&existing).is_ok() && bf.sync_all().is_ok() {
                    let _ = fs::rename(&bak_tmp, &bak_path);
                } else {
                    let _ = fs::remove_file(&bak_tmp);
                }
            }
        }
    }

    let mut tmp_file =
        File::create(&tmp_path).map_err(|e| format!("failed to create temp settings file: {e}"))?;
    tmp_file
        .write_all(&payload)
        .map_err(|e| format!("failed to write temp settings file: {e}"))?;
    tmp_file
        .sync_all()
        .map_err(|e| format!("failed to flush temp settings file: {e}"))?;
    drop(tmp_file);

    fs::rename(&tmp_path, target_path)
        .map_err(|e| format!("failed replacing settings file atomically: {e}"))?;
    Ok(())
}

pub fn load_json_with_backup<T: serde::de::DeserializeOwned>(
    target_path: &Path,
) -> Result<T, String> {
    if let Ok(bytes) = fs::read(target_path) {
        if let Ok(parsed) = serde_json::from_slice::<T>(&bytes) {
            return Ok(parsed);
        }
    }

    let file_name = target_path
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("settings.json");
    let bak_path = target_path
        .parent()
        .ok_or_else(|| "invalid settings path".to_string())?
        .join(format!("{file_name}.bak"));

    let bak_bytes =
        fs::read(&bak_path).map_err(|e| format!("no readable settings or backup file: {e}"))?;
    let parsed = serde_json::from_slice::<T>(&bak_bytes)
        .map_err(|e| format!("backup settings file is also invalid: {e}"))?;

    if let Ok(raw_val) = serde_json::from_slice::<serde_json::Value>(&bak_bytes) {
        let _ = atomic_write_json(target_path, &raw_val);
    }
    Ok(parsed)
}

fn app_settings_path(app: &AppHandle, file_name: &str) -> Option<PathBuf> {
    app.path().app_data_dir().ok().map(|d| d.join(file_name))
}

/// Checks `settings.json` on startup and restores from `.bak` if truncated/corrupt.
pub fn recover_settings_store_if_corrupt(app: &AppHandle) {
    let Some(path) = app_settings_path(app, SETTINGS_STORE_FILE) else {
        return;
    };
    if !path.exists() {
        return;
    }
    let valid_main = fs::read(&path)
        .ok()
        .and_then(|b| serde_json::from_slice::<serde_json::Value>(&b).ok())
        .is_some();
    if valid_main {
        return;
    }
    logger::log_warn(
        "settings",
        "primary settings.json is unreadable; attempting .bak recovery",
    );
    if let Ok(recovered) = load_json_with_backup::<serde_json::Value>(&path) {
        if atomic_write_json(&path, &recovered).is_ok() {
            logger::log_info("settings", "recovered settings.json from .bak backup");
        }
    }
}

fn save_store_with_backup<R: tauri::Runtime>(
    app: &AppHandle,
    store: &tauri_plugin_store::Store<R>,
) -> Result<(), String> {
    store
        .save()
        .map_err(|e| format!("failed to save settings store: {e}"))?;
    if let Some(path) = app_settings_path(app, SETTINGS_STORE_FILE) {
        if let Ok(bytes) = fs::read(&path) {
            if let Ok(val) = serde_json::from_slice::<serde_json::Value>(&bytes) {
                let _ = atomic_write_json(&path, &val);
            }
        }
    }
    Ok(())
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
    save_store_with_backup(app, &store)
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
    save_store_with_backup(app, &store)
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
    let val =
        serde_json::to_value(urls).map_err(|e| format!("failed to serialize ICS URLs: {e}"))?;
    store.set(CALENDAR_ICS_URLS_KEY, val);
    save_store_with_backup(app, &store)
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
    save_store_with_backup(app, &store)
}

pub fn load_settings_v2_blob(app: &AppHandle) -> Option<serde_json::Value> {
    if let Ok(store) = app.store(SETTINGS_STORE_FILE) {
        if let Some(val) = store.get(SETTINGS_V2_KEY) {
            return Some(val);
        }
    }
    let backup_path = app_settings_path(app, SETTINGS_V2_BACKUP_FILE)?;
    load_json_with_backup::<serde_json::Value>(&backup_path).ok()
}

pub fn save_settings_v2_blob(app: &AppHandle, blob: serde_json::Value) -> Result<(), String> {
    let serialized =
        serde_json::to_vec(&blob).map_err(|e| format!("failed to serialize v2 settings: {e}"))?;
    if serialized.len() > MAX_SETTINGS_V2_BYTES {
        return Err(format!(
            "settings payload exceeds {} byte limit",
            MAX_SETTINGS_V2_BYTES
        ));
    }

    if let Some(backup_path) = app_settings_path(app, SETTINGS_V2_BACKUP_FILE) {
        atomic_write_json(&backup_path, &blob)?;
    }

    let store = app
        .store(SETTINGS_STORE_FILE)
        .map_err(|e| format!("failed to open settings store: {e}"))?;
    store.set(SETTINGS_V2_KEY, blob);
    save_store_with_backup(app, &store)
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
    let val =
        serde_json::to_value(items).map_err(|e| format!("failed to serialize tray files: {e}"))?;
    store.set(TRAY_FILES_KEY, val);
    save_store_with_backup(app, &store)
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
    save_store_with_backup(app, &store)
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
    save_store_with_backup(app, &store)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn atomic_write_recovers_from_truncated_main_file_via_bak() {
        let dir = std::env::temp_dir().join(format!(
            "bnotch-settings-recovery-{}",
            chrono::Utc::now().timestamp_millis()
        ));
        let main_path = dir.join("settings.json");

        atomic_write_json(
            &main_path,
            &serde_json::json!({ "display": "primary", "v": 1 }),
        )
        .expect("first atomic write");
        atomic_write_json(
            &main_path,
            &serde_json::json!({ "display": "active", "v": 2 }),
        )
        .expect("second atomic write creates .bak");

        assert!(!dir.join("settings.json.tmp").exists());
        assert!(dir.join("settings.json.bak").exists());

        // Simulate crash mid-write leaving truncated invalid JSON in main file
        fs::write(&main_path, b"{\"display\":\"corrup").expect("corrupt main");

        let recovered: serde_json::Value =
            load_json_with_backup(&main_path).expect("recover from .bak");
        assert_eq!(recovered["display"], "primary");
        assert_eq!(recovered["v"], 1);

        // Recovered file is valid again
        let reread = fs::read_to_string(&main_path).expect("reread repaired file");
        assert!(serde_json::from_str::<serde_json::Value>(&reread).is_ok());

        let _ = fs::remove_dir_all(&dir);
    }
}
