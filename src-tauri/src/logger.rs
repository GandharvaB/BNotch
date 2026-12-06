use std::fs::{self, File, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};

const LOG_DIR_NAME: &str = "logs";
const LOG_FILE_NAME: &str = "bnotch.log";
const MAX_LOG_BYTES: u64 = 512 * 1024;
const MAX_ROTATED_ARCHIVES: usize = 3;

static LOG_STATE: OnceLock<Mutex<Option<PathBuf>>> = OnceLock::new();

fn state_lock() -> &'static Mutex<Option<PathBuf>> {
    LOG_STATE.get_or_init(|| Mutex::new(None))
}

/// Initializes the local-only rotating logger under `<app_data_dir>/logs/bnotch.log`.
pub fn init_log_dir(app_data_dir: &Path) -> Result<PathBuf, String> {
    let dir = app_data_dir.join(LOG_DIR_NAME);
    fs::create_dir_all(&dir).map_err(|e| format!("failed to create log directory: {e}"))?;
    let log_path = dir.join(LOG_FILE_NAME);
    if let Ok(mut guard) = state_lock().lock() {
        *guard = Some(log_path.clone());
    }
    Ok(log_path)
}

pub fn active_log_path() -> Option<PathBuf> {
    state_lock().lock().ok().and_then(|g| g.clone())
}

fn rotate_if_needed(log_path: &Path, incoming_len: u64, max_bytes: u64) -> Result<(), String> {
    let current_len = fs::metadata(log_path).map(|m| m.len()).unwrap_or(0);
    if current_len.saturating_add(incoming_len) < max_bytes {
        return Ok(());
    }

    let parent = log_path
        .parent()
        .ok_or_else(|| "invalid log file parent".to_string())?;
    let stem = log_path
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("bnotch");

    let oldest = parent.join(format!("{stem}.{MAX_ROTATED_ARCHIVES}.log"));
    let _ = fs::remove_file(oldest);

    for idx in (1..MAX_ROTATED_ARCHIVES).rev() {
        let src = parent.join(format!("{stem}.{idx}.log"));
        let dst = parent.join(format!("{stem}.{}.log", idx + 1));
        if src.exists() {
            let _ = fs::rename(&src, &dst);
        }
    }

    if log_path.exists() {
        let first_archive = parent.join(format!("{stem}.1.log"));
        let _ = fs::rename(log_path, first_archive);
    }
    Ok(())
}

/// Appends one structured line to `log_path` with size-based rotation (512 KB x 3 archives).
pub fn append_log_to_path(
    log_path: &Path,
    level: &str,
    target: &str,
    message: &str,
    max_bytes: u64,
) -> Result<(), String> {
    if let Some(parent) = log_path.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("failed creating log dir: {e}"))?;
    }
    let timestamp = chrono::Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Millis, true);
    let clean_msg = redact_home_path(message.replace(['\r', '\n'], " ").trim());
    let line = format!("[{timestamp}] [{level}] [{target}] {clean_msg}\n");

    rotate_if_needed(log_path, line.len() as u64, max_bytes)?;

    let mut file: File = OpenOptions::new()
        .create(true)
        .append(true)
        .open(log_path)
        .map_err(|e| format!("failed opening log file: {e}"))?;
    file.write_all(line.as_bytes())
        .map_err(|e| format!("failed writing log line: {e}"))?;
    Ok(())
}

pub fn log_info(target: &str, message: &str) {
    if let Some(path) = active_log_path() {
        let _ = append_log_to_path(&path, "INFO", target, message, MAX_LOG_BYTES);
    }
}

pub fn log_warn(target: &str, message: &str) {
    if let Some(path) = active_log_path() {
        let _ = append_log_to_path(&path, "WARN", target, message, MAX_LOG_BYTES);
    }
}

pub fn log_error(target: &str, message: &str) {
    if let Some(path) = active_log_path() {
        let _ = append_log_to_path(&path, "ERROR", target, message, MAX_LOG_BYTES);
    }
}

/// Replaces the current user's home directory with `<HOME>` so local diagnostics omit usernames.
pub fn redact_home_path(input: &str) -> String {
    let home = std::env::var_os("HOME")
        .or_else(|| std::env::var_os("USERPROFILE"))
        .map(|s| s.to_string_lossy().to_string())
        .filter(|s| !s.is_empty());

    let Some(home_dir) = home else {
        return input.to_string();
    };
    input.replace(&home_dir, "<HOME>")
}

/// Reads the trailing `max_lines` entries from the active log file (or empty vec if unavailable).
pub fn read_recent_redacted_lines(max_lines: usize) -> Vec<String> {
    let Some(path) = active_log_path() else {
        return Vec::new();
    };
    let Ok(content) = fs::read_to_string(path) else {
        return Vec::new();
    };
    let mut lines: Vec<String> = content.lines().map(redact_home_path).collect();
    if lines.len() > max_lines {
        lines.drain(0..(lines.len() - max_lines));
    }
    lines
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rotates_log_files_after_exceeding_max_bytes() {
        let base = std::env::temp_dir().join(format!(
            "bnotch-log-test-{}",
            chrono::Utc::now().timestamp_millis()
        ));
        let log_path = base.join("logs").join("bnotch.log");

        for i in 0..8 {
            append_log_to_path(
                &log_path,
                "INFO",
                "test",
                &format!("entry-{i:02}-payload"),
                80,
            )
            .expect("append log line");
        }

        assert!(log_path.exists());
        assert!(base.join("logs").join("bnotch.1.log").exists());
        assert!(!base.join("logs").join("bnotch.4.log").exists());

        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn redacts_user_home_directory_from_diagnostics() {
        if let Some(home) = std::env::var_os("HOME").or_else(|| std::env::var_os("USERPROFILE")) {
            let sample = format!("{}/Documents/secret.txt", home.to_string_lossy());
            assert_eq!(redact_home_path(&sample), "<HOME>/Documents/secret.txt");
        }
    }
}
