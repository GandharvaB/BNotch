use tauri::AppHandle;
use tauri_plugin_store::StoreExt;

use crate::types::DisplayMode;

const SETTINGS_STORE_FILE: &str = "settings.json";
const DISPLAY_SETTING_KEY: &str = "display";

/// Reads the persisted `display` setting (`primary` | `active` | `all`),
/// defaulting to `DisplayMode::Primary` if missing or invalid.
pub fn load_display_mode(app: &AppHandle) -> DisplayMode {
    let Ok(store) = app.store(SETTINGS_STORE_FILE) else {
        return DisplayMode::Primary;
    };

    let Some(value) = store.get(DISPLAY_SETTING_KEY) else {
        // Persist default value cleanly on first run.
        let _ = store.set(
            DISPLAY_SETTING_KEY,
            serde_json::to_value(DisplayMode::Primary).unwrap_or_default(),
        );
        let _ = store.save();
        return DisplayMode::Primary;
    };

    serde_json::from_value::<DisplayMode>(value).unwrap_or(DisplayMode::Primary)
}

/// Persists the `display` setting (`primary` | `active` | `all`).
/// Note: in Prompt 1, only `primary` behavior is implemented at runtime.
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
