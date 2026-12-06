import type { PipelineDefinition, PipelineRunResult, PipelineStep } from "../types/generated";

export function validateSanitizedFilenameComponent(name: string): string | null {
  const trimmed = name.trim();
  if (!trimmed) return "Filename cannot be empty.";
  if (
    trimmed.includes("\0") ||
    trimmed.includes("/") ||
    trimmed.includes("\\") ||
    trimmed.includes("..") ||
    trimmed === "."
  ) {
    return "Filename must not contain '/', '\\', '..', or control characters.";
  }
  return null;
}

export function validateSafeDirectoryPath(path: string): string | null {
  const trimmed = path.trim();
  if (!trimmed) return "Destination folder path cannot be empty.";
  if (trimmed.includes("\0")) return "Path contains invalid NUL character.";
  const segments = trimmed.split(/[\\/]+/);
  if (segments.includes("..")) {
    return "Path traversal ('..') is not allowed.";
  }
  return null;
}

export function validateSafeAppTarget(appTarget: string): string | null {
  const trimmed = appTarget.trim();
  if (!trimmed) return "Application name or path cannot be empty.";
  if (/[;&|`$\n\r\0]/.test(trimmed) || trimmed.includes("..")) {
    return "Application target contains disallowed shell or traversal characters.";
  }
  return null;
}

export function validatePipelineStep(step: PipelineStep): string | null {
  switch (step.kind) {
    case "copy_to_folder":
      return validateSafeDirectoryPath(step.destination);
    case "zip_archive": {
      const nameErr = validateSanitizedFilenameComponent(step.archive_name);
      if (nameErr) return nameErr;
      if (step.destination !== null && step.destination.trim().length > 0) {
        return validateSafeDirectoryPath(step.destination);
      }
      return null;
    }
    case "rename_pattern":
      return validateSanitizedFilenameComponent(step.pattern);
    case "open_with_app":
      return validateSafeAppTarget(step.app_target);
  }
}

export function validatePipelineDefinition(pipeline: PipelineDefinition): string | null {
  if (!pipeline.name.trim()) return "Pipeline name cannot be empty.";
  if (pipeline.steps.length === 0) return "Pipeline must include at least one step.";
  for (const step of pipeline.steps) {
    const err = validatePipelineStep(step);
    if (err) return err;
  }
  return null;
}

export function simulatePipelineInBrowser(
  pipeline: PipelineDefinition,
  inputPaths: string[],
): PipelineRunResult {
  const err = validatePipelineDefinition(pipeline);
  if (err) {
    throw new Error(err);
  }
  if (inputPaths.length === 0) {
    throw new Error("No files dropped onto pipeline.");
  }
  for (const p of inputPaths) {
    const pathErr = validateSafeDirectoryPath(p);
    if (pathErr) throw new Error(pathErr);
  }

  let current = [...inputPaths];
  const today = new Date().toISOString().slice(0, 10);
  const summaryNotes: string[] = [];

  for (const step of pipeline.steps) {
    if (step.kind === "copy_to_folder") {
      const dest = step.destination.replace(/[\\/]+$/, "");
      current = current.map((p) => {
        const base = p.split(/[\\/]/).pop() || "file";
        return `${dest}/${base}`;
      });
      summaryNotes.push(`Copied ${current.length} file(s) to ${dest}`);
    } else if (step.kind === "rename_pattern") {
      current = current.map((p, idx) => {
        const parts = p.split(/[\\/]/);
        const raw = parts.pop() || "file";
        const dotIdx = raw.lastIndexOf(".");
        const stem = dotIdx > 0 ? raw.slice(0, dotIdx) : raw;
        const ext = dotIdx > 0 ? raw.slice(dotIdx + 1) : "";
        let nextName = step.pattern
          .replace(/\{date\}/g, today)
          .replace(/\{name\}/g, stem)
          .replace(/\{index\}/g, String(idx + 1));
        if (ext) {
          nextName = nextName.replace(/\{ext\}/g, ext);
        } else {
          nextName = nextName.replace(/\.\{ext\}|\{ext\}/g, "");
        }
        parts.push(nextName);
        return parts.join("/");
      });
      summaryNotes.push(`Renamed ${current.length} item(s)`);
    } else if (step.kind === "zip_archive") {
      const name = step.archive_name.replace(/\{date\}/g, today);
      const finalName = name.toLowerCase().endsWith(".zip") ? name : `${name}.zip`;
      const parent =
        step.destination && step.destination.trim()
          ? step.destination.replace(/[\\/]+$/, "")
          : current[0].split(/[\\/]/).slice(0, -1).join("/") || "/tmp";
      current = [`${parent}/${finalName}`];
      summaryNotes.push(`Created ${current[0]}`);
    } else if (step.kind === "open_with_app") {
      summaryNotes.push(`Opened ${current.length} item(s) with ${step.app_target}`);
    }
  }

  return {
    pipeline_id: pipeline.id,
    pipeline_name: pipeline.name,
    output_paths: current,
    summary: summaryNotes.join(" -> "),
  };
}
