import { useState, type DragEvent } from "react";
import { useTranslation } from "react-i18next";
import { useFilesStore } from "../store/filesStore";
import { useSettingsStore } from "../store/settingsStore";
import type { PipelineDefinition } from "../types/generated";

export function DropAreaOverlay() {
  const { t } = useTranslation();
  const [hoveredTarget, setHoveredTarget] = useState<string | null>(null);
  const [emptyNotice, setEmptyNotice] = useState<string | null>(null);

  const items = useFilesStore((s) => s.items);
  const selectedIds = useFilesStore((s) => s.selectedIds);
  const copyIntoTray = useFilesStore((s) => s.copyIntoTray);
  const lastPipelineResult = useFilesStore((s) => s.lastPipelineResult);
  const error = useFilesStore((s) => s.error);
  const ingestPaths = useFilesStore((s) => s.ingestPaths);
  const setCopyIntoTray = useFilesStore((s) => s.setCopyIntoTray);
  const setExternalDragActive = useFilesStore((s) => s.setExternalDragActive);
  const setDropOverlayManualOpen = useFilesStore((s) => s.setDropOverlayManualOpen);
  const runPipeline = useFilesStore((s) => s.runPipeline);

  const pipelines = useSettingsStore((s) => s.settings.files.pipelines).filter((p) => p.enabled);

  const extractPaths = (e: DragEvent<HTMLElement>): string[] => {
    const fileNames = Array.from(e.dataTransfer.files).map((f) => f.name);
    if (fileNames.length > 0) return fileNames;
    const text = e.dataTransfer.getData("text/plain");
    if (!text) return [];
    return text
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean);
  };

  const fallbackSelectedPaths = (): string[] => {
    if (selectedIds.length > 0) {
      return items.filter((i) => selectedIds.includes(i.id)).map((i) => i.path);
    }
    return items.slice(0, 3).map((i) => i.path);
  };

  const handleDropToTray = async (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setHoveredTarget(null);
    const paths = extractPaths(e);
    if (paths.length > 0) {
      await ingestPaths(paths);
    }
    setExternalDragActive(false);
    setDropOverlayManualOpen(false);
  };

  const handleRunPipeline = async (pipeline: PipelineDefinition, paths: string[]) => {
    const effectivePaths = paths.length > 0 ? paths : fallbackSelectedPaths();
    if (effectivePaths.length === 0) {
      setEmptyNotice("Drop files here or add files to the tray first.");
      return;
    }
    setEmptyNotice(null);
    await runPipeline(pipeline, effectivePaths);
  };

  return (
    <div className="bnotch-drop-overlay" data-testid="bnotch-drop-overlay">
      <div className="bnotch-expanded-bar">
        <span className="bnotch-expanded-brand">{t("files.pipelinesTitle")}</span>
        <div className="bnotch-timer-actions">
          <label className="bnotch-toggle-label">
            <input
              type="checkbox"
              checked={copyIntoTray}
              onChange={(e) => setCopyIntoTray(e.target.checked)}
            />
            {t("files.copyIntoTray")}
          </label>
          <button
            type="button"
            className="bnotch-chip-btn"
            onClick={() => {
              setExternalDragActive(false);
              setDropOverlayManualOpen(false);
            }}
          >
            {t("common.close")}
          </button>
        </div>
      </div>

      <div className="bnotch-drop-grid">
        <div
          className={`bnotch-drop-zone ${hoveredTarget === "tray" ? "is-hovered" : ""}`}
          data-testid="drop-zone-tray"
          onDragOver={(e) => {
            e.preventDefault();
            setHoveredTarget("tray");
          }}
          onDragLeave={() => setHoveredTarget(null)}
          onDrop={(e) => void handleDropToTray(e)}
        >
          <div className="bnotch-widget-label">{t("files.addToTray")}</div>
          <div className="bnotch-peek-subtitle">
            {copyIntoTray ? t("files.copyIntoTray") : t("files.referenceOnly")}
          </div>
        </div>

        <div className="bnotch-pipeline-targets">
          {pipelines.map((pipeline) => (
            <button
              key={pipeline.id}
              type="button"
              className={`bnotch-pipeline-target ${hoveredTarget === pipeline.id ? "is-hovered" : ""}`}
              data-testid={`drop-pipeline-${pipeline.id}`}
              onDragOver={(e) => {
                e.preventDefault();
                setHoveredTarget(pipeline.id);
              }}
              onDragLeave={() => setHoveredTarget(null)}
              onDrop={(e) => {
                e.preventDefault();
                setHoveredTarget(null);
                const dropped = extractPaths(e);
                void handleRunPipeline(pipeline, dropped);
              }}
              onClick={() => void handleRunPipeline(pipeline, [])}
            >
              <span className="bnotch-widget-label">{pipeline.name}</span>
              <span className="bnotch-peek-subtitle">{pipeline.steps.length} step(s)</span>
            </button>
          ))}
        </div>
      </div>

      {error ? <div className="bnotch-error-text">{error}</div> : null}
      {!error && emptyNotice ? <div className="bnotch-peek-subtitle">{emptyNotice}</div> : null}
      {lastPipelineResult ? (
        <div className="bnotch-peek-subtitle" data-testid="pipeline-result-summary">
          {lastPipelineResult.pipeline_name}: {lastPipelineResult.summary}
        </div>
      ) : null}
    </div>
  );
}
