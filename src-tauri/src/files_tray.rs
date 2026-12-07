use std::fs;
use std::io::Cursor;
use std::path::{Component, Path, PathBuf};

use base64::engine::general_purpose::STANDARD as BASE64_STANDARD;
use base64::Engine;
use image::imageops::FilterType;
use image::ImageFormat;
use tauri::{AppHandle, Manager};

use crate::platform::PlatformBackend;
use crate::provider_types::{TrayFileItem, TrayFileStatus};

const MAX_THUMBNAIL_BYTES: u64 = 4 * 1024 * 1024;
const MAX_COPY_BYTES: u64 = 200 * 1024 * 1024;
const THUMB_SIZE_PX: u32 = 48;
pub const MAX_TRAY_ITEMS: usize = 250;

pub fn sanitize_raw_path(raw: &str) -> Result<PathBuf, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err("empty file path".into());
    }
    if trimmed.contains('\0') {
        return Err("file path contains invalid NUL byte".into());
    }
    let path = PathBuf::from(trimmed);
    for comp in path.components() {
        if matches!(comp, Component::ParentDir) {
            return Err(format!("path traversal is not allowed: {trimmed}"));
        }
    }
    if !path.is_absolute() {
        return Err(format!("relative paths are not allowed: {trimmed}"));
    }
    Ok(path)
}

/// Re-validates persisted tray items sent from frontend IPC.
pub fn validate_tray_items(items: Vec<TrayFileItem>) -> Result<Vec<TrayFileItem>, String> {
    if items.len() > MAX_TRAY_ITEMS {
        return Err(format!(
            "tray item limit exceeded ({} > {MAX_TRAY_ITEMS})",
            items.len()
        ));
    }
    for item in &items {
        sanitize_raw_path(&item.path)?;
        if !item.original_path.trim().is_empty() {
            sanitize_raw_path(&item.original_path)?;
        }
    }
    Ok(items)
}

fn sanitize_basename(raw: &str) -> String {
    let filtered: String = raw
        .chars()
        .map(|c| {
            if c == '/' || c == '\\' || c == '\0' || c.is_control() {
                '_'
            } else {
                c
            }
        })
        .collect();
    let trimmed = filtered.trim().trim_matches('.');
    if trimmed.is_empty() {
        "untitled".to_string()
    } else {
        trimmed.to_string()
    }
}

fn extract_local_image_thumbnail(path: &Path, size_bytes: u64) -> Option<String> {
    if size_bytes == 0 || size_bytes > MAX_THUMBNAIL_BYTES {
        return None;
    }
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_ascii_lowercase())?;
    if !matches!(ext.as_str(), "png" | "jpg" | "jpeg") {
        return None;
    }

    let bytes = fs::read(path).ok()?;
    let decoded = image::load_from_memory(&bytes).ok()?;
    let thumb = decoded.resize_to_fill(THUMB_SIZE_PX, THUMB_SIZE_PX, FilterType::Triangle);
    let mut png_buf = Vec::new();
    thumb
        .write_to(&mut Cursor::new(&mut png_buf), ImageFormat::Png)
        .ok()?;
    Some(format!(
        "data:image/png;base64,{}",
        BASE64_STANDARD.encode(&png_buf)
    ))
}

fn tray_storage_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let base = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("failed to resolve app_data_dir: {e}"))?;
    let dir = base.join("files-tray");
    fs::create_dir_all(&dir).map_err(|e| format!("failed to create files-tray directory: {e}"))?;
    Ok(dir)
}

fn unique_tray_copy_path(dir: &Path, original_name: &str) -> PathBuf {
    let safe_name = sanitize_basename(original_name);
    let candidate = dir.join(&safe_name);
    if !candidate.exists() {
        return candidate;
    }
    let stem = Path::new(&safe_name)
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("file");
    let ext = Path::new(&safe_name).extension().and_then(|s| s.to_str());
    let stamp = chrono::Utc::now().timestamp_millis();
    let filename = match ext {
        Some(e) if !e.is_empty() => format!("{stem}-{stamp}.{e}"),
        _ => format!("{stem}-{stamp}"),
    };
    dir.join(filename)
}

fn inspect_item_status(path: &Path, is_network_volume: bool) -> (bool, u64, TrayFileStatus) {
    match fs::symlink_metadata(path) {
        Ok(meta) => (meta.is_dir(), meta.len(), TrayFileStatus::Ok),
        Err(_) => {
            if is_network_volume {
                (false, 0, TrayFileStatus::OfflineVolume)
            } else {
                (false, 0, TrayFileStatus::Missing)
            }
        }
    }
}

pub fn ingest_paths_with_root(
    copy_dir: Option<&Path>,
    backend: &dyn PlatformBackend,
    raw_paths: &[String],
    copy_into_tray: bool,
) -> Result<Vec<TrayFileItem>, String> {
    let now = chrono::Utc::now().timestamp_millis();
    let mut items = Vec::with_capacity(raw_paths.len());

    for raw in raw_paths {
        let orig_path = sanitize_raw_path(raw)?;
        let is_net = backend.is_network_volume(&orig_path);
        let (is_dir, size_bytes, status) = inspect_item_status(&orig_path, is_net);

        let name = orig_path
            .file_name()
            .and_then(|n| n.to_str())
            .map(|s| s.to_string())
            .unwrap_or_else(|| orig_path.to_string_lossy().to_string());

        let mut stored_path = orig_path.clone();
        let mut is_copied = false;

        if copy_into_tray && status == TrayFileStatus::Ok {
            if is_dir {
                return Err(format!(
                    "\"{name}\" is a folder; folders are stored as references to avoid copying huge directory trees"
                ));
            }
            if size_bytes > MAX_COPY_BYTES {
                return Err(format!(
                    "\"{name}\" exceeds the 200 MB tray copy safeguard; store it as a reference instead"
                ));
            }
            let dir = copy_dir.ok_or_else(|| "tray copy directory unavailable".to_string())?;
            let dest = unique_tray_copy_path(dir, &name);
            fs::copy(&orig_path, &dest)
                .map_err(|e| format!("failed to copy \"{name}\" into tray: {e}"))?;
            stored_path = dest;
            is_copied = true;
        }

        // Skip disk thumbnail decoding on network shares or directories so UI never stalls.
        let thumbnail_data_url = if status == TrayFileStatus::Ok && !is_dir && !is_net {
            extract_local_image_thumbnail(&stored_path, size_bytes)
                .or_else(|| backend.file_thumbnail_or_icon_data_url(&stored_path))
        } else if status == TrayFileStatus::Ok {
            backend.file_thumbnail_or_icon_data_url(&stored_path)
        } else {
            None
        };

        let stored_str = stored_path.to_string_lossy().to_string();
        let orig_str = orig_path.to_string_lossy().to_string();
        items.push(TrayFileItem {
            id: format!("tray-{now}-{}", items.len()),
            name,
            path: stored_str,
            original_path: orig_str,
            is_copied,
            is_dir,
            size_bytes,
            is_network_volume: is_net,
            status,
            thumbnail_data_url,
            added_at_ms: now,
        });
    }

    Ok(items)
}

pub fn ingest_dropped_paths(
    app: &AppHandle,
    backend: &dyn PlatformBackend,
    raw_paths: &[String],
    copy_into_tray: bool,
) -> Result<Vec<TrayFileItem>, String> {
    let dir = if copy_into_tray {
        Some(tray_storage_dir(app)?)
    } else {
        None
    };
    ingest_paths_with_root(dir.as_deref(), backend, raw_paths, copy_into_tray)
}

pub fn refresh_tray_items(
    backend: &dyn PlatformBackend,
    mut items: Vec<TrayFileItem>,
) -> Vec<TrayFileItem> {
    for item in &mut items {
        let path = Path::new(&item.path);
        let is_net = item.is_network_volume || backend.is_network_volume(path);
        item.is_network_volume = is_net;
        let (is_dir, size_bytes, status) = inspect_item_status(path, is_net);
        if status == TrayFileStatus::Ok {
            item.is_dir = is_dir;
            item.size_bytes = size_bytes;
        }
        item.status = status;
    }
    items
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::platform::create_backend;
    use std::io::Write;

    #[test]
    fn rejects_traversal_relative_and_empty_paths() {
        let valid_sample = std::env::temp_dir()
            .join("valid.txt")
            .to_string_lossy()
            .to_string();
        assert!(sanitize_raw_path("").is_err());
        assert!(sanitize_raw_path("relative/notes.txt").is_err());
        assert!(sanitize_raw_path("/tmp/../etc/passwd").is_err());
        assert!(sanitize_raw_path("/tmp/ok\0bad").is_err());
        assert!(sanitize_raw_path(&valid_sample).is_ok());
    }

    #[test]
    fn validates_tray_item_limits_and_paths() {
        let sample = std::env::temp_dir()
            .join("a.txt")
            .to_string_lossy()
            .to_string();
        let ok = TrayFileItem {
            id: "1".into(),
            name: "a.txt".into(),
            path: sample.clone(),
            original_path: sample,
            is_copied: false,
            is_dir: false,
            size_bytes: 0,
            is_network_volume: false,
            status: TrayFileStatus::Ok,
            thumbnail_data_url: None,
            added_at_ms: 0,
        };
        assert!(validate_tray_items(vec![ok.clone()]).is_ok());

        let bad = TrayFileItem {
            path: "relative/escape.txt".into(),
            ..ok.clone()
        };
        assert!(validate_tray_items(vec![bad]).is_err());

        let too_many = vec![ok; MAX_TRAY_ITEMS + 1];
        assert!(validate_tray_items(too_many).is_err());
    }

    #[test]
    fn ingests_reference_and_detects_missing_after_delete() {
        let dir = std::env::temp_dir().join(format!(
            "bnotch-tray-test-{}",
            chrono::Utc::now().timestamp_millis()
        ));
        fs::create_dir_all(&dir).expect("create temp dir");
        let file_path = dir.join("notes.txt");
        let mut f = fs::File::create(&file_path).expect("create file");
        writeln!(f, "hello bnotch").expect("write");
        drop(f);

        let backend = create_backend();
        let items = ingest_paths_with_root(
            None,
            &*backend,
            &[file_path.to_string_lossy().to_string()],
            false,
        )
        .expect("ingest reference");

        assert_eq!(items.len(), 1);
        assert!(!items[0].is_copied);
        assert_eq!(items[0].status, TrayFileStatus::Ok);

        fs::remove_file(&file_path).expect("delete temp file");
        let refreshed = refresh_tray_items(&*backend, items);
        assert_eq!(refreshed[0].status, TrayFileStatus::Missing);

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn copies_file_into_tray_safely_and_handles_directories_as_reference() {
        let dir = std::env::temp_dir().join(format!(
            "bnotch-tray-copy-test-{}",
            chrono::Utc::now().timestamp_millis()
        ));
        let tray_dir = dir.join("tray");
        let sub_dir = dir.join("huge-folder");
        fs::create_dir_all(&tray_dir).expect("tray dir");
        fs::create_dir_all(&sub_dir).expect("sub dir");
        let src_file = dir.join("sample.png");

        let img = image::RgbaImage::from_pixel(4, 4, image::Rgba([20, 120, 220, 255]));
        img.save(&src_file).expect("write png");

        let backend = create_backend();
        let copied = ingest_paths_with_root(
            Some(&tray_dir),
            &*backend,
            &[src_file.to_string_lossy().to_string()],
            true,
        )
        .expect("copy png");

        assert!(copied[0].is_copied);
        assert_ne!(copied[0].path, copied[0].original_path);
        assert!(copied[0]
            .thumbnail_data_url
            .as_deref()
            .unwrap_or("")
            .starts_with("data:image/png;base64,"));

        // Directories reject copy_into_tray safeguard rather than walking huge folder trees
        let folder_copy_res = ingest_paths_with_root(
            Some(&tray_dir),
            &*backend,
            &[sub_dir.to_string_lossy().to_string()],
            true,
        );
        assert!(folder_copy_res.is_err());

        // Directories ingest instantaneously as references
        let folder_ref = ingest_paths_with_root(
            Some(&tray_dir),
            &*backend,
            &[sub_dir.to_string_lossy().to_string()],
            false,
        )
        .expect("ingest folder reference");
        assert!(folder_ref[0].is_dir);
        assert_eq!(folder_ref[0].status, TrayFileStatus::Ok);

        let _ = fs::remove_dir_all(&dir);
    }
}
