import { useEffect, type DragEvent } from "react";
import { open as openFileDialog } from "@tauri-apps/plugin-dialog";
import { useTranslation } from "react-i18next";
import { isTauriRuntime } from "../lib/tauriBridge";
import { useFilesStore } from "../store/filesStore";
import { useSettingsStore } from "../store/settingsStore";

function formatFileSize(bytes: number, isDir: boolean): string {
  if (isDir) return "Folder";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function FileGlyph({ isDir }: { isDir: boolean }) {
  if (isDir) {
    return (
      <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
        <path
          d="M2 4.5C2 3.7 2.7 3 3.5 3h3l1.3 1.4H12.5C13.3 4.4 14 5 14 5.9V12c0 .8-.7 1.5-1.5 1.5h-9C2.7 13.5 2 12.8 2 12V4.5z"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.3"
        />
      </svg>
    );
  }
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
      <path
        d="M4 2.5h5l3 3V13.5H4V2.5z"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.3"
        strokeLinejoin="round"
      />
      <path d="M9 2.5v3h3" fill="none" stroke="currentColor" strokeWidth="1.3" />
    </svg>
  );
}

export function FilesTrayWidget() {
  const { t } = useTranslation();
  const items = useFilesStore((s) => s.items);
  const selectedIds = useFilesStore((s) => s.selectedIds);
  const copyIntoTray = useFilesStore((s) => s.copyIntoTray);
  const error = useFilesStore((s) => s.error);
  const hydrate = useFilesStore((s) => s.hydrate);
  const setCopyIntoTray = useFilesStore((s) => s.setCopyIntoTray);
  const ingestPaths = useFilesStore((s) => s.ingestPaths);
  const toggleSelect = useFilesStore((s) => s.toggleSelect);
  const removeSelected = useFilesStore((s) => s.removeSelected);
  const clearAll = useFilesStore((s) => s.clearAll);
  const startDragOut = useFilesStore((s) => s.startDragOut);
  const revealItem = useFilesStore((s) => s.revealItem);
  const refreshStatuses = useFilesStore((s) => s.refreshStatuses);

  const defaultDropMode = useSettingsStore((s) => s.settings.files.defaultDropMode);

  useEffect(() => {
    void hydrate();
  }, [hydrate]);

  useEffect(() => {
    setCopyIntoTray(defaultDropMode === "copy");
  }, [defaultDropMode, setCopyIntoTray]);

  const handleBrowse = async () => {
    if (!isTauriRuntime()) {
      await ingestPaths([`/Users/demo/Documents/spec-${items.length + 1}.pdf`]);
      return;
    }
    const picked = await openFileDialog({ multiple: true });
    if (Array.isArray(picked)) {
      await ingestPaths(picked);
    } else if (typeof picked === "string") {
      await ingestPaths([picked]);
    }
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    const dropped = Array.from(e.dataTransfer.files).map((f) => f.name);
    if (dropped.length > 0) {
      void ingestPaths(dropped);
    }
  };

  const handleDragStart = (e: DragEvent<HTMLDivElement>, path: string, id: string) => {
    const paths = selectedIds.includes(id)
      ? items.filter((it) => selectedIds.includes(it.id) && it.status === "ok").map((it) => it.path)
      : [path];

    e.dataTransfer.setData("text/plain", paths.join("\n"));
    e.dataTransfer.effectAllowed = "copyMove";
    if (isTauriRuntime()) {
      e.preventDefault();
      void startDragOut(paths);
    }
  };

  return (
    <div
      className="bnotch-widget-card"
      data-testid="files-tray-widget"
      onDragOver={(e) => e.preventDefault()}
      onDrop={handleDrop}
    >
      <div className="bnotch-widget-header">
        <span className="bnotch-widget-label">{t("files.title")}</span>
        <div className="bnotch-timer-actions">
          <button type="button" className="bnotch-chip-btn" onClick={() => void handleBrowse()}>
            {t("common.add")}
          </button>
          {items.length > 0 ? (
            <button
              type="button"
              className="bnotch-chip-btn"
              onClick={() => void refreshStatuses()}
            >
              Verify
            </button>
          ) : null}
        </div>
      </div>

      <div className="bnotch-files-toolbar">
        <label className="bnotch-toggle-label">
          <input
            type="checkbox"
            checked={copyIntoTray}
            onChange={(e) => setCopyIntoTray(e.target.checked)}
          />
          {t("files.copyIntoTray")}
        </label>
        <div className="bnotch-timer-actions">
          {selectedIds.length > 0 ? (
            <>
              <button type="button" className="bnotch-chip-btn" onClick={() => void startDragOut()}>
                Drag ({selectedIds.length})
              </button>
              <button
                type="button"
                className="bnotch-chip-btn"
                onClick={() => void removeSelected()}
              >
                {t("common.remove")}
              </button>
            </>
          ) : null}
          {items.length > 0 ? (
            <button type="button" className="bnotch-chip-btn" onClick={() => void clearAll()}>
              {t("files.clearAll")}
            </button>
          ) : null}
        </div>
      </div>

      {error ? <div className="bnotch-error-text">{error}</div> : null}

      {items.length === 0 ? (
        <div className="bnotch-peek-subtitle">{t("files.dropHere")}</div>
      ) : (
        <div className="bnotch-files-list">
          {items.map((item) => {
            const selected = selectedIds.includes(item.id);
            return (
              <div
                key={item.id}
                draggable={item.status === "ok"}
                onDragStart={(e) => handleDragStart(e, item.path, item.id)}
                onClick={(e) => toggleSelect(item.id, e.metaKey || e.ctrlKey || e.shiftKey)}
                className={`bnotch-file-row ${selected ? "is-selected" : ""}`}
                data-testid="files-tray-item"
              >
                <div className="bnotch-file-left">
                  <input
                    type="checkbox"
                    aria-label={`Select ${item.name}`}
                    checked={selected}
                    onClick={(e) => e.stopPropagation()}
                    onChange={() => toggleSelect(item.id, true)}
                  />
                  {item.thumbnail_data_url ? (
                    <img
                      src={item.thumbnail_data_url}
                      alt={item.name}
                      className="bnotch-media-thumb-sm"
                    />
                  ) : (
                    <FileGlyph isDir={item.is_dir} />
                  )}
                  <div className="bnotch-file-meta">
                    <span className="bnotch-calendar-title bnotch-truncate">{item.name}</span>
                    <span className="bnotch-peek-subtitle">
                      {formatFileSize(item.size_bytes, item.is_dir)}
                      {item.is_copied ? " · Copied" : " · Ref"}
                      {item.is_network_volume ? ` · ${t("files.network")}` : ""}
                    </span>
                  </div>
                </div>

                <div className="bnotch-timer-actions">
                  {item.status !== "ok" ? (
                    <span className="bnotch-error-text">
                      {item.status === "offline_volume" ? t("files.offline") : t("files.missing")}
                    </span>
                  ) : (
                    <button
                      type="button"
                      className="bnotch-chip-btn"
                      onClick={(e) => {
                        e.stopPropagation();
                        void revealItem(item.path);
                      }}
                    >
                      Reveal
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export default FilesTrayWidget;
