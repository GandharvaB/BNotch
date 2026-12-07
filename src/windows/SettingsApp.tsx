import { useId, useRef, useState, type KeyboardEvent } from "react";
import { useTranslation } from "react-i18next";
import { invoke } from "@tauri-apps/api/core";
import { open as openDialog, save as saveDialog } from "@tauri-apps/plugin-dialog";
import { check as checkForUpdate, type Update } from "@tauri-apps/plugin-updater";
import { IslandContainer } from "../components/IslandContainer";
import { islandRegistry, useEngineStore } from "../engine/engineStore";
import type { WidgetSettingField } from "../engine/registry";
import { useEffectiveAccessibility, useGlassStore } from "../glass/glassStore";
import { isTauriRuntime } from "../lib/tauriBridge";
import { useProviderStore } from "../providers/providerStore";
import {
  dispatchMockAction,
  setBackendProviderMode,
  setProviderEnabled,
} from "../providers/useProvider";
import { useFilesStore } from "../store/filesStore";
import { useNotesTodosStore } from "../store/notesTodosStore";
import { useSettingsStore } from "../store/settingsStore";
import type { PipelineDefinition, PipelineStep, ProviderName } from "../types/generated";
import type { DisplayMode } from "../types/island";
import "./SettingsApp.css";

type SettingsTabId =
  "general" | "gestures" | "activities" | "widgets" | "files" | "glass" | "about";

const TAB_IDS: SettingsTabId[] = [
  "general",
  "gestures",
  "activities",
  "widgets",
  "files",
  "glass",
  "about",
];

function RangeField({
  label,
  value,
  min,
  max,
  step = 1,
  unit = "",
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  onChange: (val: number) => void;
}) {
  const id = useId();
  return (
    <div className="settings-field">
      <div className="settings-range-label">
        <label htmlFor={id}>{label}</label>
        <span>
          {value}
          {unit}
        </span>
      </div>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
      />
    </div>
  );
}

export function SettingsApp() {
  const { t } = useTranslation();
  const [activeTab, setActiveTab] = useState<SettingsTabId>("general");
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [importDraft, setImportDraft] = useState("");
  const [shortcutDraft, setShortcutDraft] = useState<string | null>(null);
  const [previewWallpaper, setPreviewWallpaper] = useState<"aurora" | "sunset" | "light">("aurora");
  const [diagnosticsText, setDiagnosticsText] = useState<string | null>(null);
  const [diagnosticsMessage, setDiagnosticsMessage] = useState<string | null>(null);
  const [updateStatus, setUpdateStatus] = useState<string | null>(null);
  const [availableUpdate, setAvailableUpdate] = useState<Update | null>(null);
  const [checkingUpdate, setCheckingUpdate] = useState(false);

  const tabRefs = useRef<Partial<Record<SettingsTabId, HTMLButtonElement | null>>>({});

  const settings = useSettingsStore((s) => s.settings);
  const updateSettings = useSettingsStore((s) => s.updateSettings);
  const exportJson = useSettingsStore((s) => s.exportJson);
  const importJson = useSettingsStore((s) => s.importJson);
  const resetAll = useSettingsStore((s) => s.resetAll);

  const capabilities = useGlassStore((s) => s.capabilities);
  const setGlassTheme = useGlassStore((s) => s.setTheme);
  const effectiveA11y = useEffectiveAccessibility();
  const setA11yOverride = useGlassStore((s) => s.setA11yOverride);
  const a11yOverrides = useGlassStore((s) => s.a11yOverrides);

  const dispatchEngine = useEngineStore((s) => s.dispatch);
  const view = useEngineStore((s) => s.machine.view);
  useEngineStore((s) => s.registryRevision);

  const providerMode = useProviderStore((s) => s.mode);
  const providerStates = useProviderStore((s) => s.states);

  const notificationsUnsupported = providerStates.notifications.kind === "unsupported";
  const allWidgets = islandRegistry
    .getWidgets(false)
    .filter((w) => !(notificationsUnsupported && w.plugin.id === "live-notifications"));

  const handleTabKeyDown = (idx: number, e: KeyboardEvent<HTMLButtonElement>) => {
    let targetIdx: number | null = null;
    if (e.key === "ArrowRight") targetIdx = (idx + 1) % TAB_IDS.length;
    else if (e.key === "ArrowLeft") targetIdx = (idx - 1 + TAB_IDS.length) % TAB_IDS.length;
    else if (e.key === "Home") targetIdx = 0;
    else if (e.key === "End") targetIdx = TAB_IDS.length - 1;

    if (targetIdx !== null) {
      e.preventDefault();
      const nextTab = TAB_IDS[targetIdx];
      setActiveTab(nextTab);
      tabRefs.current[nextTab]?.focus();
    }
  };

  const handleExport = async () => {
    setErrorMessage(null);
    const json = exportJson();
    if (isTauriRuntime()) {
      try {
        const dest = await saveDialog({
          defaultPath: "bnotch-settings-v2.json",
          filters: [{ name: "JSON", extensions: ["json"] }],
        });
        if (dest) {
          setImportDraft(json);
          setStatusMessage(`Exported backup preview for ${dest}`);
        }
        return;
      } catch (err: unknown) {
        setErrorMessage(err instanceof Error ? err.message : "Export cancelled");
      }
    }
    setImportDraft(json);
    setStatusMessage("Exported JSON backup into backup box below.");
  };

  const handleImport = async () => {
    setErrorMessage(null);
    setStatusMessage(null);
    const res = await importJson(importDraft);
    if (res.ok) {
      setStatusMessage("Imported and migrated settings cleanly.");
    } else {
      setErrorMessage(res.error);
    }
  };

  const handleResetAll = async () => {
    setErrorMessage(null);
    await resetAll();
    useNotesTodosStore.getState().resetAll();
    useFilesStore.getState().resetMockTray();
    setStatusMessage("All settings reset to v2 defaults.");
  };

  const handleCopyDiagnostics = async () => {
    setDiagnosticsMessage(null);
    let report = "";
    if (isTauriRuntime()) {
      try {
        report = await invoke<string>("get_diagnostics_report");
      } catch (err) {
        report = `BNotch Diagnostics Error: ${err instanceof Error ? err.message : String(err)}`;
      }
    } else {
      report = [
        "# BNotch Diagnostics Report (Local Only)",
        "Privacy notice: generated locally on this device; zero network traffic sent.",
        "Version: 0.1.0",
        'Developer: Developed by "BELLI"',
        `Glass Tier: ${capabilities.tier} (${capabilities.os})`,
        `ReduceMotion=${effectiveA11y.reduceMotion} ReduceTransparency=${effectiveA11y.reduceTransparency} IncreaseContrast=${effectiveA11y.increaseContrast}`,
      ].join("\n");
    }

    setDiagnosticsText(report);
    try {
      if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(report);
        setDiagnosticsMessage("Copied local diagnostics to clipboard (no network traffic sent).");
      } else {
        setDiagnosticsMessage("Generated local diagnostics below (clipboard API unavailable).");
      }
    } catch {
      setDiagnosticsMessage("Generated local diagnostics below (clipboard permission denied).");
    }
  };

  const handleCheckForUpdates = async () => {
    setUpdateStatus(null);
    if (!isTauriRuntime()) {
      setUpdateStatus("Signed update checks require the desktop BNotch application.");
      return;
    }
    setCheckingUpdate(true);
    try {
      const upd = await checkForUpdate();
      if (upd) {
        setAvailableUpdate(upd);
        setUpdateStatus(`Update v${upd.version} available (current v${upd.currentVersion}).`);
      } else {
        setAvailableUpdate(null);
        setUpdateStatus("BNotch 0.1.0 is up to date.");
      }
    } catch (err) {
      setUpdateStatus(
        `Update check unavailable (${err instanceof Error ? err.message : "offline or unsigned release"}).`,
      );
    } finally {
      setCheckingUpdate(false);
    }
  };

  const handleInstallUpdate = async () => {
    if (!availableUpdate) return;
    setCheckingUpdate(true);
    setUpdateStatus(`Downloading and verifying update v${availableUpdate.version}...`);
    try {
      await availableUpdate.downloadAndInstall();
      setUpdateStatus("Update installed. Relaunch BNotch if not automatically restarted.");
    } catch (err) {
      setUpdateStatus(`Update install failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setCheckingUpdate(false);
    }
  };

  const updatePipeline = (nextList: PipelineDefinition[]) => {
    void updateSettings((curr) => ({
      ...curr,
      files: { ...curr.files, pipelines: nextList },
    }));
  };

  const handleAddCustomPipeline = () => {
    const next: PipelineDefinition = {
      id: `custom-${Date.now()}`,
      name: "Custom ZIP & Rename",
      description: "Rename files safely and create a compressed bundle.",
      enabled: true,
      built_in: false,
      steps: [
        { kind: "rename_pattern", pattern: "{date}-{index}-{name}.{ext}" },
        { kind: "zip_archive", archive_name: "bundle-{date}.zip", destination: null },
      ],
    };
    updatePipeline([...settings.files.pipelines, next]);
  };

  const handleBrowseStepFolder = async (pipeId: string, stepIdx: number) => {
    if (!isTauriRuntime()) return;
    const folder = await openDialog({ directory: true, multiple: false });
    if (typeof folder !== "string") return;
    updatePipeline(
      settings.files.pipelines.map((pipe) =>
        pipe.id !== pipeId
          ? pipe
          : {
              ...pipe,
              steps: pipe.steps.map((st, idx) =>
                idx === stepIdx && st.kind === "copy_to_folder"
                  ? { ...st, destination: folder }
                  : st,
              ),
            },
      ),
    );
  };

  const displayId = useId();
  const launchId = useId();
  const shortcutId = useId();
  const langId = useId();
  const backupId = useId();
  const dropModeId = useId();

  return (
    <div
      className="settings-root"
      data-theme={settings.glass.theme}
      data-testid="settings-window-root"
    >
      <header className="settings-header">
        <div className="settings-brand">
          <img src="/bnotch-logo.jpg" alt="BNotch logo" className="settings-brand-logo" />
          <div>
            <h1 className="settings-title">{t("settings.windowTitle")}</h1>
            <p className="settings-subtitle">
              Schema v{settings.schemaVersion} · Tier {capabilities.tier} · {capabilities.os} ·{" "}
              {t("app.developedBy")}
            </p>
          </div>
        </div>
        <div className="settings-btn-row">
          {statusMessage ? (
            <span className="settings-status-msg" role="status">
              {statusMessage}
            </span>
          ) : null}
          {errorMessage ? (
            <span className="settings-error-msg" role="alert">
              {errorMessage}
            </span>
          ) : null}
        </div>
      </header>

      <nav aria-label="Settings sections">
        <div className="settings-tablist" role="tablist" aria-label="Settings tabs">
          {TAB_IDS.map((tabId, idx) => (
            <button
              key={tabId}
              ref={(el) => {
                tabRefs.current[tabId] = el;
              }}
              id={`tab-${tabId}`}
              type="button"
              role="tab"
              aria-selected={activeTab === tabId}
              tabIndex={activeTab === tabId ? 0 : -1}
              className="settings-tab"
              onKeyDown={(e) => handleTabKeyDown(idx, e)}
              onClick={() => setActiveTab(tabId)}
            >
              {t(`settings.tabs.${tabId}`)}
            </button>
          ))}
        </div>
      </nav>

      <main className="settings-main">
        {/* 1. GENERAL */}
        <section
          role="tabpanel"
          id="panel-general"
          aria-labelledby="tab-general"
          hidden={activeTab !== "general"}
          className="settings-panel-stack"
        >
          <div className="settings-card">
            <h2 className="settings-section-heading">{t("settings.tabs.general")}</h2>
            <div className="settings-field-grid">
              <div className="settings-field">
                <label htmlFor={displayId}>{t("settings.general.displayMode")}</label>
                <select
                  id={displayId}
                  className="settings-select"
                  value={settings.general.display}
                  onChange={(e) =>
                    void updateSettings((curr) => ({
                      ...curr,
                      general: { ...curr.general, display: e.target.value as DisplayMode },
                    }))
                  }
                >
                  <option value="primary">{t("settings.general.displayPrimary")}</option>
                  <option value="active">{t("settings.general.displayActive")}</option>
                  <option value="all">{t("settings.general.displayAll")}</option>
                </select>
              </div>

              <div className="settings-field">
                <label htmlFor={langId}>{t("settings.general.language")}</label>
                <select
                  id={langId}
                  className="settings-select"
                  value={settings.general.language}
                  onChange={() => {}}
                >
                  <option value="en">English (en)</option>
                </select>
              </div>

              <div className="settings-field">
                <label htmlFor={shortcutId}>{t("settings.general.globalShortcut")}</label>
                <div className="settings-btn-row">
                  <input
                    id={shortcutId}
                    type="text"
                    className="settings-input"
                    value={shortcutDraft ?? settings.general.toggleShortcut}
                    onChange={(e) => setShortcutDraft(e.target.value)}
                  />
                  <button
                    type="button"
                    className="settings-btn settings-btn--primary"
                    onClick={() => {
                      const val = (shortcutDraft ?? settings.general.toggleShortcut).trim();
                      if (!val) return;
                      void updateSettings((curr) => ({
                        ...curr,
                        general: { ...curr.general, toggleShortcut: val },
                      }));
                      setShortcutDraft(null);
                      setStatusMessage(`Shortcut updated to ${val}`);
                    }}
                  >
                    {t("common.save")}
                  </button>
                </div>
              </div>
            </div>

            <div className="settings-checkbox-row">
              <input
                id={launchId}
                type="checkbox"
                checked={settings.general.launchAtLogin}
                onChange={(e) =>
                  void updateSettings((curr) => ({
                    ...curr,
                    general: { ...curr.general, launchAtLogin: e.target.checked },
                  }))
                }
              />
              <label htmlFor={launchId}>{t("settings.general.launchAtLogin")}</label>
            </div>
          </div>

          <div className="settings-card">
            <h2 className="settings-section-heading">{t("settings.general.backup")}</h2>
            <div className="settings-field">
              <label htmlFor={backupId}>Settings JSON Payload</label>
              <textarea
                id={backupId}
                rows={5}
                className="settings-input"
                value={importDraft}
                onChange={(e) => setImportDraft(e.target.value)}
              />
            </div>
            <div className="settings-btn-row">
              <button type="button" className="settings-btn" onClick={() => void handleExport()}>
                {t("settings.general.exportJson")}
              </button>
              <button
                type="button"
                className="settings-btn settings-btn--primary"
                onClick={() => void handleImport()}
              >
                {t("settings.general.importJson")}
              </button>
              <button
                type="button"
                className="settings-btn settings-btn--danger"
                onClick={() => void handleResetAll()}
              >
                {t("settings.general.resetAll")}
              </button>
            </div>
          </div>
        </section>

        {/* 2. GESTURES */}
        <section
          role="tabpanel"
          id="panel-gestures"
          aria-labelledby="tab-gestures"
          hidden={activeTab !== "gestures"}
          className="settings-panel-stack"
        >
          <div className="settings-card">
            <h2 className="settings-section-heading">{t("settings.tabs.gestures")}</h2>
            <div className="settings-field-grid">
              <label className="settings-checkbox-row">
                <input
                  type="checkbox"
                  checked={settings.gestures.enabled}
                  onChange={(e) =>
                    void updateSettings((curr) => ({
                      ...curr,
                      gestures: { ...curr.gestures, enabled: e.target.checked },
                    }))
                  }
                />
                Enable trackpad and pointer gestures
              </label>
              <label className="settings-checkbox-row">
                <input
                  type="checkbox"
                  checked={settings.gestures.invertVertical}
                  onChange={(e) =>
                    void updateSettings((curr) => ({
                      ...curr,
                      gestures: { ...curr.gestures, invertVertical: e.target.checked },
                    }))
                  }
                />
                Invert vertical swipe
              </label>
              <label className="settings-checkbox-row">
                <input
                  type="checkbox"
                  checked={settings.gestures.invertHorizontal}
                  onChange={(e) =>
                    void updateSettings((curr) => ({
                      ...curr,
                      gestures: { ...curr.gestures, invertHorizontal: e.target.checked },
                    }))
                  }
                />
                Invert horizontal swipe
              </label>
              <label className="settings-checkbox-row">
                <input
                  type="checkbox"
                  checked={settings.gestures.alwaysOpenOnHover}
                  onChange={(e) =>
                    void updateSettings((curr) => ({
                      ...curr,
                      gestures: { ...curr.gestures, alwaysOpenOnHover: e.target.checked },
                    }))
                  }
                />
                Always open on hover
              </label>
              <label className="settings-checkbox-row">
                <input
                  type="checkbox"
                  checked={settings.gestures.autoReturnDismissed}
                  onChange={(e) =>
                    void updateSettings((curr) => ({
                      ...curr,
                      gestures: { ...curr.gestures, autoReturnDismissed: e.target.checked },
                    }))
                  }
                />
                Auto-return dismissed activities
              </label>
            </div>

            <div className="settings-field-grid">
              <RangeField
                label="Vertical swipe threshold"
                value={settings.gestures.verticalThresholdPx}
                min={16}
                max={120}
                unit="px"
                onChange={(val) =>
                  void updateSettings((curr) => ({
                    ...curr,
                    gestures: { ...curr.gestures, verticalThresholdPx: val },
                  }))
                }
              />
              <RangeField
                label="Horizontal swipe threshold"
                value={settings.gestures.horizontalThresholdPx}
                min={16}
                max={120}
                unit="px"
                onChange={(val) =>
                  void updateSettings((curr) => ({
                    ...curr,
                    gestures: { ...curr.gestures, horizontalThresholdPx: val },
                  }))
                }
              />
              <RangeField
                label="Inactivity timeout"
                value={settings.gestures.inactivityTimeoutMs / 1000}
                min={3}
                max={60}
                unit="s"
                onChange={(val) =>
                  void updateSettings((curr) => ({
                    ...curr,
                    gestures: { ...curr.gestures, inactivityTimeoutMs: val * 1000 },
                  }))
                }
              />
              <RangeField
                label="Auto-return delay"
                value={settings.gestures.autoReturnDelayMs / 1000}
                min={3}
                max={60}
                unit="s"
                onChange={(val) =>
                  void updateSettings((curr) => ({
                    ...curr,
                    gestures: { ...curr.gestures, autoReturnDelayMs: val * 1000 },
                  }))
                }
              />
            </div>
          </div>
        </section>

        {/* 3. ACTIVITIES + LIVE PREVIEW */}
        <section
          role="tabpanel"
          id="panel-activities"
          aria-labelledby="tab-activities"
          hidden={activeTab !== "activities"}
          className="settings-panel-stack"
        >
          <div className="settings-card">
            <h2 className="settings-section-heading">Live Island Activity Preview</h2>
            <div className="settings-btn-row">
              <button
                type="button"
                className="settings-btn"
                onClick={() => dispatchEngine({ type: "leave" })}
              >
                Idle ({view.kind})
              </button>
              <button
                type="button"
                className="settings-btn"
                onClick={() => void dispatchMockAction({ command: "mediaTogglePlay" })}
              >
                Toggle Mock Media
              </button>
              <button
                type="button"
                className="settings-btn"
                onClick={() =>
                  void dispatchMockAction({
                    command: "calendarTriggerSoon",
                    title: "Team Sync",
                    minutes_from_now: 5,
                  })
                }
              >
                Trigger Calendar Soon
              </button>
              <button
                type="button"
                className="settings-btn"
                onClick={() => dispatchEngine({ type: "click" })}
              >
                Expand Preview
              </button>
              <button
                type="button"
                className={`settings-btn ${providerMode === "mock" ? "settings-btn--primary" : ""}`}
                onClick={() =>
                  void setBackendProviderMode(providerMode === "mock" ? "native" : "mock")
                }
              >
                Provider Mode: {providerMode}
              </button>
            </div>
            <div className="settings-preview-stage" data-testid="settings-activities-preview">
              <div className="settings-preview-canvas">
                <IslandContainer previewMode />
              </div>
            </div>
          </div>

          <div className="settings-card">
            <h2 className="settings-section-heading">Media & Visualizer</h2>
            <div className="settings-field-grid">
              <RangeField
                label="Album corner radius"
                value={settings.media.albumCornerRadiusPx}
                min={0}
                max={20}
                unit="px"
                onChange={(val) =>
                  void updateSettings((curr) => ({
                    ...curr,
                    media: { ...curr.media, albumCornerRadiusPx: val },
                  }))
                }
              />
              <div className="settings-field">
                <label htmlFor="vis-style-select">Visualizer style</label>
                <select
                  id="vis-style-select"
                  className="settings-select"
                  value={settings.media.visualizerStyle}
                  onChange={(e) =>
                    void updateSettings((curr) => ({
                      ...curr,
                      media: {
                        ...curr.media,
                        visualizerStyle: e.target.value as "bars" | "waves" | "pulse",
                      },
                    }))
                  }
                >
                  <option value="bars">{t("media.visualizerStyles.bars")}</option>
                  <option value="waves">{t("media.visualizerStyles.waves")}</option>
                  <option value="pulse">{t("media.visualizerStyles.pulse")}</option>
                </select>
              </div>
              <div className="settings-field">
                <label htmlFor="color-mode-select">Effect color mode</label>
                <select
                  id="color-mode-select"
                  className="settings-select"
                  value={settings.media.effectColorMode}
                  onChange={(e) =>
                    void updateSettings((curr) => ({
                      ...curr,
                      media: {
                        ...curr.media,
                        effectColorMode: e.target.value as "colorful" | "white",
                      },
                    }))
                  }
                >
                  <option value="colorful">{t("media.colorModes.colorful")}</option>
                  <option value="white">{t("media.colorModes.white")}</option>
                </select>
              </div>
            </div>
            <label className="settings-checkbox-row">
              <input
                type="checkbox"
                checked={settings.media.songChangeFlash}
                onChange={(e) =>
                  void updateSettings((curr) => ({
                    ...curr,
                    media: { ...curr.media, songChangeFlash: e.target.checked },
                  }))
                }
              />
              Flash artwork highlight on song change
            </label>
          </div>

          <div className="settings-card">
            <h2 className="settings-section-heading">Calendar Window & Providers</h2>
            <div className="settings-field-grid">
              <RangeField
                label="Days behind"
                value={settings.calendar.daysBehind}
                min={0}
                max={7}
                unit="d"
                onChange={(val) =>
                  void updateSettings((curr) => ({
                    ...curr,
                    calendar: { ...curr.calendar, daysBehind: val },
                  }))
                }
              />
              <RangeField
                label="Days ahead"
                value={settings.calendar.daysAhead}
                min={1}
                max={30}
                unit="d"
                onChange={(val) =>
                  void updateSettings((curr) => ({
                    ...curr,
                    calendar: { ...curr.calendar, daysAhead: val },
                  }))
                }
              />
            </div>
            <div className="settings-btn-row">
              <label className="settings-checkbox-row">
                <input
                  type="checkbox"
                  checked={settings.calendar.showAllDayEvents}
                  onChange={(e) =>
                    void updateSettings((curr) => ({
                      ...curr,
                      calendar: { ...curr.calendar, showAllDayEvents: e.target.checked },
                    }))
                  }
                />
                Show all-day events
              </label>
              <label className="settings-checkbox-row">
                <input
                  type="checkbox"
                  checked={settings.calendar.showMultiDayEvents}
                  onChange={(e) =>
                    void updateSettings((curr) => ({
                      ...curr,
                      calendar: { ...curr.calendar, showMultiDayEvents: e.target.checked },
                    }))
                  }
                />
                Show multi-day events
              </label>
            </div>
            <div className="settings-btn-row">
              {(["media", "calendar", "power", "hud", "notifications"] as ProviderName[]).map(
                (pName) => {
                  if (pName === "notifications" && notificationsUnsupported) return null;
                  const state = providerStates[pName];
                  const active = state.kind !== "disabled";
                  return (
                    <label key={pName} className="settings-checkbox-row">
                      <input
                        type="checkbox"
                        checked={active}
                        onChange={(e) => void setProviderEnabled(pName, e.target.checked)}
                      />
                      Enable {pName}
                    </label>
                  );
                },
              )}
            </div>
          </div>
        </section>

        {/* 4. WIDGETS */}
        <section
          role="tabpanel"
          id="panel-widgets"
          aria-labelledby="tab-widgets"
          hidden={activeTab !== "widgets"}
          className="settings-panel-stack"
        >
          <div className="settings-card">
            <h2 className="settings-section-heading">{t("settings.tabs.widgets")}</h2>
            {allWidgets.map((item, idx) => (
              <div key={item.plugin.id} className="settings-list-item">
                <div className="settings-btn-row">
                  <label className="settings-checkbox-row">
                    <input
                      type="checkbox"
                      checked={item.enabled}
                      onChange={(e) =>
                        void islandRegistry.setWidgetEnabled(item.plugin.id, e.target.checked)
                      }
                    />
                    <strong>
                      {item.plugin.name} ({item.plugin.cellWidth} cells)
                    </strong>
                  </label>
                  <button
                    type="button"
                    className="settings-btn"
                    disabled={idx === 0}
                    onClick={() => {
                      const ids = allWidgets.map((w) => w.plugin.id);
                      const [moved] = ids.splice(idx, 1);
                      ids.splice(idx - 1, 0, moved);
                      void islandRegistry.reorderWidgets(ids);
                    }}
                  >
                    Move Up
                  </button>
                </div>

                {Object.entries(item.plugin.settingsSchema).length > 0 ? (
                  <div className="settings-btn-row">
                    {Object.entries(item.plugin.settingsSchema).map(
                      ([key, field]: [string, WidgetSettingField]) => {
                        if (field.type === "boolean") {
                          return (
                            <label key={key} className="settings-checkbox-row">
                              <input
                                type="checkbox"
                                checked={Boolean(item.settings[key])}
                                onChange={(e) =>
                                  void islandRegistry.updateWidgetSetting(
                                    item.plugin.id,
                                    key,
                                    e.target.checked,
                                  )
                                }
                              />
                              {field.label}
                            </label>
                          );
                        }
                        if (field.type === "number") {
                          const inputId = `${item.plugin.id}-${key}`;
                          return (
                            <div key={key} className="settings-btn-row">
                              <label htmlFor={inputId}>{field.label}</label>
                              <input
                                id={inputId}
                                type="number"
                                className="settings-input"
                                min={field.min}
                                max={field.max}
                                value={Number(item.settings[key] ?? field.default)}
                                onChange={(e) =>
                                  void islandRegistry.updateWidgetSetting(
                                    item.plugin.id,
                                    key,
                                    Number(e.target.value),
                                  )
                                }
                              />
                            </div>
                          );
                        }
                        return null;
                      },
                    )}
                  </div>
                ) : null}
              </div>
            ))}
          </div>
        </section>

        {/* 5. FILES & PIPELINE EDITOR */}
        <section
          role="tabpanel"
          id="panel-files"
          aria-labelledby="tab-files"
          hidden={activeTab !== "files"}
          className="settings-panel-stack"
        >
          <div className="settings-card">
            <h2 className="settings-section-heading">{t("files.title")}</h2>
            <div className="settings-field">
              <label htmlFor={dropModeId}>Default drop behavior</label>
              <select
                id={dropModeId}
                className="settings-select"
                value={settings.files.defaultDropMode}
                onChange={(e) =>
                  void updateSettings((curr) => ({
                    ...curr,
                    files: {
                      ...curr.files,
                      defaultDropMode: e.target.value as "reference" | "copy",
                    },
                  }))
                }
              >
                <option value="reference">{t("files.referenceOnly")}</option>
                <option value="copy">{t("files.copyIntoTray")}</option>
              </select>
            </div>
          </div>

          <div className="settings-card">
            <div className="settings-btn-row">
              <h2 className="settings-section-heading">{t("files.pipelinesTitle")}</h2>
              <button
                type="button"
                className="settings-btn settings-btn--primary"
                onClick={handleAddCustomPipeline}
              >
                + New Pipeline
              </button>
            </div>
            <p className="settings-subtitle">
              All pipeline paths are sanitized and run natively without arbitrary shell execution.
            </p>

            {settings.files.pipelines.map((pipe) => (
              <div
                key={pipe.id}
                className="settings-list-item"
                data-testid={`pipeline-editor-${pipe.id}`}
              >
                <div className="settings-btn-row">
                  <label className="settings-checkbox-row">
                    <input
                      type="checkbox"
                      checked={pipe.enabled}
                      onChange={(e) =>
                        updatePipeline(
                          settings.files.pipelines.map((p) =>
                            p.id === pipe.id ? { ...p, enabled: e.target.checked } : p,
                          ),
                        )
                      }
                    />
                    <strong>{pipe.name}</strong>
                    {pipe.built_in ? <span>(Built-in)</span> : null}
                  </label>
                  <button
                    type="button"
                    className="settings-btn"
                    onClick={() => {
                      const extra: PipelineStep = {
                        kind: "rename_pattern",
                        pattern: "{name}-{index}.{ext}",
                      };
                      updatePipeline(
                        settings.files.pipelines.map((p) =>
                          p.id === pipe.id ? { ...p, steps: [...p.steps, extra] } : p,
                        ),
                      );
                    }}
                  >
                    + Step
                  </button>
                  {!pipe.built_in ? (
                    <button
                      type="button"
                      className="settings-btn settings-btn--danger"
                      onClick={() =>
                        updatePipeline(settings.files.pipelines.filter((p) => p.id !== pipe.id))
                      }
                    >
                      {t("common.delete")}
                    </button>
                  ) : null}
                </div>

                {pipe.steps.map((step, sIdx) => (
                  <div key={sIdx} className="settings-btn-row">
                    <select
                      aria-label={`Pipeline ${pipe.name} step ${sIdx + 1} type`}
                      className="settings-select"
                      value={step.kind}
                      onChange={(e) => {
                        const kind = e.target.value as PipelineStep["kind"];
                        let replacement: PipelineStep;
                        if (kind === "copy_to_folder") {
                          replacement = {
                            kind: "copy_to_folder",
                            destination: "",
                            overwrite: false,
                          };
                        } else if (kind === "zip_archive") {
                          replacement = {
                            kind: "zip_archive",
                            archive_name: "archive-{date}.zip",
                            destination: null,
                          };
                        } else if (kind === "rename_pattern") {
                          replacement = { kind: "rename_pattern", pattern: "{date}_{name}.{ext}" };
                        } else {
                          replacement = { kind: "open_with_app", app_target: "Preview" };
                        }
                        updatePipeline(
                          settings.files.pipelines.map((p) =>
                            p.id === pipe.id
                              ? {
                                  ...p,
                                  steps: p.steps.map((old, i) => (i === sIdx ? replacement : old)),
                                }
                              : p,
                          ),
                        );
                      }}
                    >
                      <option value="copy_to_folder">Copy to folder</option>
                      <option value="zip_archive">ZIP archive</option>
                      <option value="rename_pattern">Rename pattern</option>
                      <option value="open_with_app">Open with app</option>
                    </select>

                    {step.kind === "copy_to_folder" ? (
                      <>
                        <input
                          type="text"
                          aria-label="Destination folder"
                          className="settings-input"
                          value={step.destination}
                          onChange={(e) =>
                            updatePipeline(
                              settings.files.pipelines.map((p) =>
                                p.id === pipe.id
                                  ? {
                                      ...p,
                                      steps: p.steps.map((st, i) =>
                                        i === sIdx && st.kind === "copy_to_folder"
                                          ? { ...st, destination: e.target.value }
                                          : st,
                                      ),
                                    }
                                  : p,
                              ),
                            )
                          }
                        />
                        {isTauriRuntime() ? (
                          <button
                            type="button"
                            className="settings-btn"
                            onClick={() => void handleBrowseStepFolder(pipe.id, sIdx)}
                          >
                            {t("common.browse")}
                          </button>
                        ) : null}
                      </>
                    ) : step.kind === "zip_archive" ? (
                      <input
                        type="text"
                        aria-label="Archive filename"
                        className="settings-input"
                        value={step.archive_name}
                        onChange={(e) =>
                          updatePipeline(
                            settings.files.pipelines.map((p) =>
                              p.id === pipe.id
                                ? {
                                    ...p,
                                    steps: p.steps.map((st, i) =>
                                      i === sIdx && st.kind === "zip_archive"
                                        ? { ...st, archive_name: e.target.value }
                                        : st,
                                    ),
                                  }
                                : p,
                            ),
                          )
                        }
                      />
                    ) : step.kind === "rename_pattern" ? (
                      <input
                        type="text"
                        aria-label="Rename pattern"
                        className="settings-input"
                        value={step.pattern}
                        onChange={(e) =>
                          updatePipeline(
                            settings.files.pipelines.map((p) =>
                              p.id === pipe.id
                                ? {
                                    ...p,
                                    steps: p.steps.map((st, i) =>
                                      i === sIdx && st.kind === "rename_pattern"
                                        ? { ...st, pattern: e.target.value }
                                        : st,
                                    ),
                                  }
                                : p,
                            ),
                          )
                        }
                      />
                    ) : (
                      <input
                        type="text"
                        aria-label="Application target"
                        className="settings-input"
                        value={step.app_target}
                        onChange={(e) =>
                          updatePipeline(
                            settings.files.pipelines.map((p) =>
                              p.id === pipe.id
                                ? {
                                    ...p,
                                    steps: p.steps.map((st, i) =>
                                      i === sIdx && st.kind === "open_with_app"
                                        ? { ...st, app_target: e.target.value }
                                        : st,
                                    ),
                                  }
                                : p,
                            ),
                          )
                        }
                      />
                    )}

                    {pipe.steps.length > 1 ? (
                      <button
                        type="button"
                        className="settings-btn"
                        onClick={() =>
                          updatePipeline(
                            settings.files.pipelines.map((p) =>
                              p.id === pipe.id
                                ? { ...p, steps: p.steps.filter((_, i) => i !== sIdx) }
                                : p,
                            ),
                          )
                        }
                      >
                        {t("common.remove")}
                      </button>
                    ) : null}
                  </div>
                ))}
              </div>
            ))}
          </div>
        </section>

        {/* 6. GLASS + LIVE PREVIEW */}
        <section
          role="tabpanel"
          id="panel-glass"
          aria-labelledby="tab-glass"
          hidden={activeTab !== "glass"}
          className="settings-panel-stack"
        >
          <div className="settings-card">
            <h2 className="settings-section-heading">Live Liquid Glass Preview</h2>
            <div className="settings-btn-row">
              <button
                type="button"
                className={`settings-btn ${settings.glass.theme === "dark" ? "settings-btn--primary" : ""}`}
                onClick={() => {
                  setGlassTheme("dark");
                  void updateSettings((curr) => ({
                    ...curr,
                    glass: { ...curr.glass, theme: "dark" },
                  }));
                }}
              >
                Dark Glass
              </button>
              <button
                type="button"
                className={`settings-btn ${settings.glass.theme === "light" ? "settings-btn--primary" : ""}`}
                onClick={() => {
                  setGlassTheme("light");
                  void updateSettings((curr) => ({
                    ...curr,
                    glass: { ...curr.glass, theme: "light" },
                  }));
                }}
              >
                Light Glass
              </button>
              <button
                type="button"
                className="settings-btn"
                onClick={() => setPreviewWallpaper("aurora")}
              >
                Aurora Backdrop
              </button>
              <button
                type="button"
                className="settings-btn"
                onClick={() => setPreviewWallpaper("sunset")}
              >
                Sunset Backdrop
              </button>
              <button
                type="button"
                className="settings-btn"
                onClick={() => setPreviewWallpaper("light")}
              >
                Light Backdrop
              </button>
            </div>

            <div
              className="settings-preview-stage"
              data-wallpaper={previewWallpaper}
              data-testid="settings-glass-preview"
            >
              <div className="settings-preview-canvas">
                <IslandContainer previewMode />
              </div>
            </div>
          </div>

          <div className="settings-card">
            <h2 className="settings-section-heading">Glass Material & Spring Tokens</h2>
            <div className="settings-field-grid">
              <RangeField
                label="Backdrop blur"
                value={settings.glass.blurPx}
                min={0}
                max={48}
                unit="px"
                onChange={(val) =>
                  void updateSettings((curr) => ({
                    ...curr,
                    glass: { ...curr.glass, blurPx: val },
                  }))
                }
              />
              <RangeField
                label="Saturation"
                value={settings.glass.saturationPct}
                min={100}
                max={260}
                unit="%"
                onChange={(val) =>
                  void updateSettings((curr) => ({
                    ...curr,
                    glass: { ...curr.glass, saturationPct: val },
                  }))
                }
              />
              <RangeField
                label="Tint opacity"
                value={settings.glass.tintOpacity}
                min={0}
                max={1}
                step={0.02}
                onChange={(val) =>
                  void updateSettings((curr) => ({
                    ...curr,
                    glass: { ...curr.glass, tintOpacity: val },
                  }))
                }
              />
              <RangeField
                label="Specular intensity"
                value={settings.glass.specularIntensity}
                min={0}
                max={1}
                step={0.02}
                onChange={(val) =>
                  void updateSettings((curr) => ({
                    ...curr,
                    glass: { ...curr.glass, specularIntensity: val },
                  }))
                }
              />
              <RangeField
                label="Rim opacity"
                value={settings.glass.rimOpacity}
                min={0}
                max={1}
                step={0.02}
                onChange={(val) =>
                  void updateSettings((curr) => ({
                    ...curr,
                    glass: { ...curr.glass, rimOpacity: val },
                  }))
                }
              />
              <RangeField
                label="Refraction strength"
                value={settings.glass.refractionStrength}
                min={0}
                max={45}
                onChange={(val) =>
                  void updateSettings((curr) => ({
                    ...curr,
                    glass: { ...curr.glass, refractionStrength: val },
                  }))
                }
              />
              <RangeField
                label="Morph stiffness"
                value={settings.glass.morphSpring.stiffness}
                min={120}
                max={700}
                step={10}
                onChange={(val) =>
                  void updateSettings((curr) => ({
                    ...curr,
                    glass: {
                      ...curr.glass,
                      morphSpring: { ...curr.glass.morphSpring, stiffness: val },
                    },
                  }))
                }
              />
              <RangeField
                label="Morph damping"
                value={settings.glass.morphSpring.damping}
                min={12}
                max={60}
                onChange={(val) =>
                  void updateSettings((curr) => ({
                    ...curr,
                    glass: {
                      ...curr.glass,
                      morphSpring: { ...curr.glass.morphSpring, damping: val },
                    },
                  }))
                }
              />
            </div>

            <div className="settings-btn-row">
              <label className="settings-checkbox-row">
                <input
                  type="checkbox"
                  checked={effectiveA11y.reduceTransparency}
                  onChange={(e) =>
                    setA11yOverride({
                      reduceTransparency:
                        a11yOverrides.reduceTransparency === null ? e.target.checked : null,
                    })
                  }
                />
                Simulate Reduce Transparency
              </label>
              <label className="settings-checkbox-row">
                <input
                  type="checkbox"
                  checked={effectiveA11y.reduceMotion}
                  onChange={(e) =>
                    setA11yOverride({
                      reduceMotion: a11yOverrides.reduceMotion === null ? e.target.checked : null,
                    })
                  }
                />
                Simulate Reduce Motion
              </label>
            </div>
          </div>
        </section>

        {/* 7. ABOUT */}
        <section
          role="tabpanel"
          id="panel-about"
          aria-labelledby="tab-about"
          hidden={activeTab !== "about"}
          className="settings-panel-stack"
        >
          <div className="settings-card">
            <h2 className="settings-section-heading">About BNotch</h2>
            <p className="settings-about-credit" data-testid="about-developed-by">
              {t("app.developedBy")}
            </p>
            <div className="settings-about-grid">
              <div>
                <strong>Version:</strong> 0.1.0 (MIT License)
              </div>
              <div>
                <strong>Developer:</strong> BELLI ({t("app.developedBy")})
              </div>
              <div>
                <strong>Glass Tier:</strong> Tier {capabilities.tier} ({capabilities.os})
              </div>
              <div>
                <strong>Telemetry:</strong> None (100% local on-device storage)
              </div>
              <div>
                <strong>Media Adapter (macOS):</strong> ungive/mediaremote-adapter v0.8.0
                (BSD-3-Clause)
              </div>
            </div>
            <p className="settings-subtitle">
              {t("app.developedBy")} · Built with Tauri v2, React, Zustand, Motion, and i18next.
              Original open-source architecture designed for macOS and Windows.
            </p>
            <div className="settings-btn-row">
              <button
                type="button"
                className="settings-btn settings-btn--primary"
                disabled={checkingUpdate}
                onClick={() => void handleCheckForUpdates()}
              >
                {checkingUpdate ? "Checking..." : "Check for Updates"}
              </button>
              {availableUpdate ? (
                <button
                  type="button"
                  className="settings-btn settings-btn--primary"
                  disabled={checkingUpdate}
                  onClick={() => void handleInstallUpdate()}
                >
                  Install v{availableUpdate.version}
                </button>
              ) : null}
              <button
                type="button"
                className="settings-btn"
                onClick={() => void handleCopyDiagnostics()}
              >
                Copy Diagnostics
              </button>
            </div>
            {updateStatus ? (
              <p className="settings-status-msg" role="status">
                {updateStatus}
              </p>
            ) : null}
            {diagnosticsMessage ? (
              <p className="settings-status-msg" role="status">
                {diagnosticsMessage}
              </p>
            ) : null}
            {diagnosticsText ? (
              <textarea
                aria-label="Local diagnostics output"
                readOnly
                rows={7}
                className="settings-textarea"
                value={diagnosticsText}
              />
            ) : null}
          </div>
        </section>
      </main>
    </div>
  );
}

export default SettingsApp;
