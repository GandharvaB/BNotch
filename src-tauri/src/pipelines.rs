use std::collections::HashSet;
use std::fs::{self, File};
use std::io;
use std::path::{Component, Path, PathBuf};

use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipWriter};

use crate::files_tray::sanitize_raw_path;
use crate::platform::PlatformBackend;
use crate::provider_types::{PipelineDefinition, PipelineRunResult, PipelineStep};

const MAX_DIR_ZIP_ENTRIES: usize = 500;
const MAX_DIR_ZIP_DEPTH: usize = 6;

pub fn default_built_in_pipelines() -> Vec<PipelineDefinition> {
    vec![
        PipelineDefinition {
            id: "builtin-zip".into(),
            name: "Archive to ZIP".into(),
            description: "Bundle dropped files safely into a timestamped ZIP archive.".into(),
            enabled: true,
            built_in: true,
            steps: vec![PipelineStep::ZipArchive {
                archive_name: "bnotch-archive-{date}.zip".into(),
                destination: None,
            }],
        },
        PipelineDefinition {
            id: "builtin-date-rename".into(),
            name: "Date Prefix Rename".into(),
            description: "Prefix each file basename with YYYY-MM-DD safely in place.".into(),
            enabled: true,
            built_in: true,
            steps: vec![PipelineStep::RenamePattern {
                pattern: "{date}_{name}.{ext}".into(),
            }],
        },
        PipelineDefinition {
            id: "builtin-copy-zip".into(),
            name: "Stage Copy + ZIP".into(),
            description: "Copy dropped files into a folder and compress an archive alongside."
                .into(),
            enabled: true,
            built_in: true,
            steps: vec![PipelineStep::ZipArchive {
                archive_name: "bnotch-package-{date}.zip".into(),
                destination: None,
            }],
        },
    ]
}

/// Sanitizes a single relative filename component (for ZIP entries, archive names, or renames).
/// Prevents directory traversal (`..`), path separators, NUL bytes, and control chars.
pub fn sanitize_filename_component(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err("filename cannot be empty".into());
    }
    if trimmed.contains('\0')
        || trimmed.contains('/')
        || trimmed.contains('\\')
        || trimmed.contains("..")
        || trimmed == "."
    {
        return Err(format!("unsafe filename component rejected: {trimmed}"));
    }
    let clean: String = trimmed
        .chars()
        .filter(|c| !c.is_control() && *c != ':')
        .collect();
    if clean.is_empty() || clean == "." || clean == ".." {
        return Err(format!("invalid filename after sanitization: {trimmed}"));
    }
    Ok(clean)
}

pub fn validate_directory_target(raw: &str) -> Result<PathBuf, String> {
    let path = sanitize_raw_path(raw)?;
    if let Ok(meta) = fs::symlink_metadata(&path) {
        if !meta.is_dir() {
            return Err(format!("destination is not a folder: {}", path.display()));
        }
    } else {
        fs::create_dir_all(&path)
            .map_err(|e| format!("failed to create destination folder: {e}"))?;
    }
    Ok(path)
}

const BLOCKED_SCRIPT_EXTENSIONS: &[&str] = &[
    "bat", "cmd", "ps1", "psm1", "vbs", "vbe", "js", "jse", "wsf", "wsh", "sh", "zsh", "bash",
    "command",
];

pub fn validate_app_target(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err("application path or name cannot be empty".into());
    }
    if trimmed.contains('\0')
        || trimmed.contains('\n')
        || trimmed.contains('\r')
        || trimmed.contains(';')
        || trimmed.contains('|')
        || trimmed.contains('&')
        || trimmed.contains('`')
        || trimmed.contains('$')
    {
        return Err(format!("unsafe application target rejected: {trimmed}"));
    }
    let path = Path::new(trimmed);
    for comp in path.components() {
        if matches!(comp, Component::ParentDir) {
            return Err("application path cannot contain '..'".into());
        }
    }
    if let Some(ext) = path.extension().and_then(|e| e.to_str()) {
        let lower = ext.to_ascii_lowercase();
        if BLOCKED_SCRIPT_EXTENSIONS.contains(&lower.as_str()) {
            return Err(format!("script targets are not allowed: {trimmed}"));
        }
    }
    Ok(trimmed.to_string())
}

fn expand_date_tokens(input: &str) -> String {
    let today = chrono::Local::now().format("%Y-%m-%d").to_string();
    input.replace("{date}", &today)
}

fn expand_rename_pattern(
    pattern: &str,
    stem: &str,
    ext: Option<&str>,
    index: usize,
) -> Result<String, String> {
    let mut rendered = expand_date_tokens(pattern)
        .replace("{name}", stem)
        .replace("{index}", &(index + 1).to_string());

    if let Some(e) = ext.filter(|s| !s.is_empty()) {
        rendered = rendered.replace("{ext}", e);
    } else {
        rendered = rendered.replace(".{ext}", "").replace("{ext}", "");
    }

    sanitize_filename_component(&rendered)
}

fn unique_dest_file(dir: &Path, filename: &str, overwrite: bool) -> Result<PathBuf, String> {
    let safe_name = sanitize_filename_component(filename)?;
    let target = dir.join(&safe_name);
    if overwrite || !target.exists() {
        return Ok(target);
    }
    let stem = Path::new(&safe_name)
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("archive");
    let ext = Path::new(&safe_name).extension().and_then(|s| s.to_str());
    for idx in 1..=999 {
        let next = match ext {
            Some(e) if !e.is_empty() => format!("{stem}-{idx}.{e}"),
            _ => format!("{stem}-{idx}"),
        };
        let cand = dir.join(next);
        if !cand.exists() {
            return Ok(cand);
        }
    }
    Err("could not allocate unique filename in destination folder".into())
}

fn zip_add_recursive(
    writer: &mut ZipWriter<File>,
    src: &Path,
    archive_prefix: &str,
    depth: usize,
    count: &mut usize,
    options: SimpleFileOptions,
) -> Result<(), String> {
    if depth > MAX_DIR_ZIP_DEPTH || *count >= MAX_DIR_ZIP_ENTRIES {
        return Ok(());
    }
    let meta =
        fs::symlink_metadata(src).map_err(|e| format!("failed to read {}: {e}", src.display()))?;
    if meta.file_type().is_symlink() {
        return Ok(());
    }

    if meta.is_file() {
        *count += 1;
        writer
            .start_file(archive_prefix, options)
            .map_err(|e| format!("zip entry start error: {e}"))?;
        let mut f = File::open(src).map_err(|e| format!("open {} failed: {e}", src.display()))?;
        io::copy(&mut f, writer).map_err(|e| format!("zip write failed: {e}"))?;
        return Ok(());
    }

    if meta.is_dir() {
        let entries =
            fs::read_dir(src).map_err(|e| format!("read_dir {} failed: {e}", src.display()))?;
        for entry in entries.flatten() {
            if *count >= MAX_DIR_ZIP_ENTRIES {
                break;
            }
            let entry_name = entry.file_name();
            let raw = entry_name.to_string_lossy();
            let Ok(safe) = sanitize_filename_component(&raw) else {
                continue;
            };
            let next_prefix = format!("{archive_prefix}/{safe}");
            zip_add_recursive(
                writer,
                &entry.path(),
                &next_prefix,
                depth + 1,
                count,
                options,
            )?;
        }
    }
    Ok(())
}

const MAX_PIPELINE_INPUTS: usize = 100;
const MAX_PIPELINE_STEPS: usize = 12;

pub fn execute_pipeline(
    backend: &dyn PlatformBackend,
    pipeline: &PipelineDefinition,
    raw_inputs: &[String],
) -> Result<PipelineRunResult, String> {
    if raw_inputs.is_empty() {
        return Err("no input files provided to pipeline".into());
    }
    if raw_inputs.len() > MAX_PIPELINE_INPUTS {
        return Err(format!(
            "too many input files for pipeline ({} > {MAX_PIPELINE_INPUTS})",
            raw_inputs.len()
        ));
    }
    if pipeline.steps.len() > MAX_PIPELINE_STEPS {
        return Err(format!(
            "too many pipeline steps ({} > {MAX_PIPELINE_STEPS})",
            pipeline.steps.len()
        ));
    }

    let mut current_paths = Vec::with_capacity(raw_inputs.len());
    let mut seen = HashSet::new();
    for raw in raw_inputs {
        let p = sanitize_raw_path(raw)?;
        if !p.exists() {
            return Err(format!("input path does not exist: {}", p.display()));
        }
        if seen.insert(p.clone()) {
            current_paths.push(p);
        }
    }

    let mut notes = Vec::new();

    for step in &pipeline.steps {
        match step {
            PipelineStep::CopyToFolder {
                destination,
                overwrite,
            } => {
                let dest_dir = validate_directory_target(destination)?;
                let mut next_paths = Vec::with_capacity(current_paths.len());
                for src in &current_paths {
                    if src.is_dir() {
                        return Err(format!(
                            "CopyToFolder skips directories for safety: {}",
                            src.display()
                        ));
                    }
                    let raw_name = src
                        .file_name()
                        .and_then(|n| n.to_str())
                        .ok_or_else(|| "invalid source file name".to_string())?;
                    let target = unique_dest_file(&dest_dir, raw_name, *overwrite)?;
                    fs::copy(src, &target)
                        .map_err(|e| format!("failed copying {}: {e}", src.display()))?;
                    next_paths.push(target);
                }
                notes.push(format!(
                    "Copied {} file(s) to {}",
                    next_paths.len(),
                    dest_dir.display()
                ));
                current_paths = next_paths;
            }
            PipelineStep::RenamePattern { pattern } => {
                let mut next_paths = Vec::with_capacity(current_paths.len());
                for (idx, src) in current_paths.iter().enumerate() {
                    let parent = src
                        .parent()
                        .ok_or_else(|| "cannot rename filesystem root".to_string())?;
                    let stem = src
                        .file_stem()
                        .and_then(|s| s.to_str())
                        .ok_or_else(|| "missing file stem".to_string())?;
                    let ext = src.extension().and_then(|s| s.to_str());
                    let new_name = expand_rename_pattern(pattern, stem, ext, idx)?;
                    let target = parent.join(&new_name);
                    if target != *src {
                        if target.exists() {
                            return Err(format!(
                                "rename target already exists: {}",
                                target.display()
                            ));
                        }
                        fs::rename(src, &target)
                            .map_err(|e| format!("rename {} failed: {e}", src.display()))?;
                    }
                    next_paths.push(target);
                }
                notes.push(format!("Renamed {} item(s)", next_paths.len()));
                current_paths = next_paths;
            }
            PipelineStep::ZipArchive {
                archive_name,
                destination,
            } => {
                let dest_dir = match destination.as_deref() {
                    Some(raw) if !raw.trim().is_empty() => validate_directory_target(raw)?,
                    _ => current_paths[0]
                        .parent()
                        .map(Path::to_path_buf)
                        .ok_or_else(|| "cannot resolve archive parent folder".to_string())?,
                };
                let mut rendered = sanitize_filename_component(&expand_date_tokens(archive_name))?;
                if !rendered.to_ascii_lowercase().ends_with(".zip") {
                    rendered.push_str(".zip");
                }
                let zip_path = unique_dest_file(&dest_dir, &rendered, false)?;
                let zip_file = File::create(&zip_path)
                    .map_err(|e| format!("failed to create zip {}: {e}", zip_path.display()))?;
                let mut writer = ZipWriter::new(zip_file);
                let options =
                    SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);
                let mut count = 0usize;
                for src in &current_paths {
                    let raw_name = src
                        .file_name()
                        .and_then(|n| n.to_str())
                        .ok_or_else(|| "invalid zip member name".to_string())?;
                    let safe_name = sanitize_filename_component(raw_name)?;
                    zip_add_recursive(&mut writer, src, &safe_name, 0, &mut count, options)?;
                }
                writer
                    .finish()
                    .map_err(|e| format!("failed finalizing zip archive: {e}"))?;
                notes.push(format!(
                    "Created {} ({} item(s))",
                    zip_path.display(),
                    count
                ));
                current_paths = vec![zip_path];
            }
            PipelineStep::OpenWithApp { app_target } => {
                let app = validate_app_target(app_target)?;
                backend.open_with_app(&app, &current_paths)?;
                notes.push(format!("Opened {} item(s) with {app}", current_paths.len()));
            }
        }
    }

    Ok(PipelineRunResult {
        pipeline_id: pipeline.id.clone(),
        pipeline_name: pipeline.name.clone(),
        output_paths: current_paths
            .into_iter()
            .map(|p| p.to_string_lossy().to_string())
            .collect(),
        summary: if notes.is_empty() {
            "Pipeline completed".into()
        } else {
            notes.join(" -> ")
        },
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::platform::create_backend;
    use std::io::Write;
    use zip::ZipArchive as ZipReader;

    #[test]
    fn blocks_path_traversal_and_shell_injection_in_names_and_apps() {
        assert!(sanitize_filename_component("../evil.zip").is_err());
        assert!(sanitize_filename_component("sub/file.txt").is_err());
        assert!(sanitize_filename_component("a\\b.txt").is_err());
        assert!(validate_app_target("/Applications/Preview.app; rm -rf /").is_err());
        assert!(validate_app_target("TextEdit && whoami").is_err());
        assert!(validate_app_target("/tmp/evil.command").is_err());
        assert!(validate_app_target("/tmp/evil.ps1").is_err());
        assert!(validate_app_target("payload.bat").is_err());
        assert!(validate_app_target("Preview").is_ok());
    }

    #[test]
    fn enforces_pipeline_input_and_step_limits() {
        let backend = create_backend();
        let def = PipelineDefinition {
            id: "limit".into(),
            name: "Limit".into(),
            description: "".into(),
            enabled: true,
            built_in: false,
            steps: vec![PipelineStep::RenamePattern {
                pattern: "{name}.{ext}".into(),
            }],
        };
        let sample_input = std::env::temp_dir()
            .join("a.txt")
            .to_string_lossy()
            .to_string();
        let too_many_inputs = vec![sample_input.clone(); MAX_PIPELINE_INPUTS + 1];
        assert!(execute_pipeline(&*backend, &def, &too_many_inputs).is_err());

        let too_many_steps_def = PipelineDefinition {
            steps: vec![
                PipelineStep::RenamePattern {
                    pattern: "{name}.{ext}".into()
                };
                MAX_PIPELINE_STEPS + 1
            ],
            ..def
        };
        assert!(execute_pipeline(&*backend, &too_many_steps_def, &[sample_input]).is_err());
    }

    #[test]
    fn executes_copy_rename_and_zip_pipeline_safely() {
        let base = std::env::temp_dir().join(format!(
            "bnotch-pipe-test-{}",
            chrono::Utc::now().timestamp_millis()
        ));
        let dest = base.join("staged");
        fs::create_dir_all(&base).expect("base dir");

        let input_file = base.join("report.txt");
        let mut f = File::create(&input_file).expect("input");
        writeln!(f, "pipeline payload").expect("write");
        drop(f);

        let pipeline = PipelineDefinition {
            id: "test-chain".into(),
            name: "Copy Rename Zip".into(),
            description: "Chained test".into(),
            enabled: true,
            built_in: false,
            steps: vec![
                PipelineStep::CopyToFolder {
                    destination: dest.to_string_lossy().to_string(),
                    overwrite: false,
                },
                PipelineStep::RenamePattern {
                    pattern: "doc-{index}-{name}.{ext}".into(),
                },
                PipelineStep::ZipArchive {
                    archive_name: "out.zip".into(),
                    destination: None,
                },
            ],
        };

        let backend = create_backend();
        let result = execute_pipeline(
            &*backend,
            &pipeline,
            &[input_file.to_string_lossy().to_string()],
        )
        .expect("execute pipeline");

        assert_eq!(result.output_paths.len(), 1);
        let zip_path = PathBuf::from(&result.output_paths[0]);
        assert!(zip_path.exists());

        let reader_file = File::open(&zip_path).expect("open zip");
        let mut archive = ZipReader::new(reader_file).expect("read zip");
        assert_eq!(archive.len(), 1);
        assert_eq!(
            archive.by_index(0).expect("entry").name(),
            "doc-1-report.txt"
        );

        let _ = fs::remove_dir_all(&base);
    }
}
