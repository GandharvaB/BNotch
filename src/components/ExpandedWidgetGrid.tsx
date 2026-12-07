import { useState } from "react";
import { useTranslation } from "react-i18next";
import { islandRegistry, useEngineStore } from "../engine/engineStore";
import type { WidgetSettingField } from "../engine/registry";
import { openSettingsWindow } from "../lib/tauriBridge";
import { useProviderStore } from "../providers/providerStore";
import { completeProviderOnboarding } from "../providers/useProvider";
import { useFilesStore } from "../store/filesStore";
import { OnboardingPanel } from "./OnboardingPanel";
import { PowerBadge } from "./PowerBadge";

export function ExpandedWidgetGrid() {
  const { t } = useTranslation();
  const [permissionsOpen, setPermissionsOpen] = useState(false);
  const dispatch = useEngineStore((s) => s.dispatch);
  const settingsOpen = useEngineStore((s) => s.settingsOpen);
  const setSettingsOpen = useEngineStore((s) => s.setSettingsOpen);
  const engineConfig = useEngineStore((s) => s.engineConfig);
  const gestureConfig = useEngineStore((s) => s.gestureConfig);
  const updateEngineConfig = useEngineStore((s) => s.updateEngineConfig);
  const updateGestureConfig = useEngineStore((s) => s.updateGestureConfig);
  const lastNav = useEngineStore((s) => s.machine.lastNavigationIntent);
  const typingLocked = useEngineStore((s) => s.machine.typingLocked);
  useEngineStore((s) => s.registryRevision);

  const notificationsState = useProviderStore((s) => s.states.notifications);
  const onboardingLoaded = useProviderStore((s) => s.onboardingLoaded);
  const onboardingCompleted = useProviderStore((s) => s.onboardingCompleted);

  const notificationsUnsupported = notificationsState.kind === "unsupported";
  const allWidgets = islandRegistry
    .getWidgets(false)
    .filter((w) => !(notificationsUnsupported && w.plugin.id === "live-notifications"));
  const enabledWidgets = allWidgets.filter((w) => w.enabled);

  return (
    <div className="bnotch-expanded-panel" data-testid="bnotch-expanded-panel">
      <div className="bnotch-expanded-bar">
        <div className="bnotch-expanded-title-group">
          <img src="/bnotch-logo.jpg" alt="BNotch" className="bnotch-brand-logo" />
          <span className="bnotch-expanded-brand">BNotch</span>
          <PowerBadge />
          {lastNav ? (
            <span className="bnotch-nav-pill" data-testid="bnotch-nav-intent">
              Swipe: {lastNav.direction}
            </span>
          ) : null}
          {typingLocked ? <span className="bnotch-lock-pill">Typing Lock</span> : null}
        </div>

        <div className="bnotch-expanded-actions">
          <button
            type="button"
            className="bnotch-chip-btn"
            onClick={() => useFilesStore.getState().setDropOverlayManualOpen(true)}
          >
            {t("expanded.filesDrop")}
          </button>
          <button
            type="button"
            className="bnotch-chip-btn"
            onClick={() => {
              void openSettingsWindow();
              dispatch({ type: "swipeUp" });
            }}
          >
            {t("expanded.settings")}
          </button>
          <button
            type="button"
            className={`bnotch-chip-btn ${permissionsOpen ? "bnotch-chip-btn--primary" : ""}`}
            onClick={() => {
              setPermissionsOpen((v) => !v);
              setSettingsOpen(false);
            }}
          >
            {permissionsOpen ? t("expanded.widgets") : t("expanded.permissions")}
          </button>
          <button
            type="button"
            className={`bnotch-chip-btn ${settingsOpen ? "bnotch-chip-btn--primary" : ""}`}
            onClick={() => {
              setPermissionsOpen(false);
              setSettingsOpen(!settingsOpen);
            }}
          >
            {settingsOpen ? t("expanded.widgets") : t("expanded.configure")}
          </button>
          <button
            type="button"
            className="bnotch-chip-btn"
            aria-label="Collapse island"
            onClick={() => dispatch({ type: "swipeUp" })}
          >
            {t("common.close")}
          </button>
        </div>
      </div>

      {onboardingLoaded && !onboardingCompleted && !permissionsOpen && !settingsOpen ? (
        <div className="bnotch-onboarding-callout" data-testid="bnotch-onboarding-callout">
          <span className="bnotch-peek-subtitle">
            First-run check: permissions stay off until you enable a feature.
          </span>
          <div className="bnotch-timer-actions">
            <button
              type="button"
              className="bnotch-chip-btn bnotch-chip-btn--primary"
              onClick={() => setPermissionsOpen(true)}
            >
              Review Permissions
            </button>
            <button
              type="button"
              className="bnotch-chip-btn"
              onClick={() => void completeProviderOnboarding(true)}
            >
              Dismiss
            </button>
          </div>
        </div>
      ) : null}

      {permissionsOpen ? (
        <OnboardingPanel />
      ) : settingsOpen ? (
        <div className="bnotch-settings-pane" data-testid="bnotch-widget-settings">
          <div className="bnotch-settings-row">
            <label className="bnotch-toggle-label">
              <input
                type="checkbox"
                checked={engineConfig.alwaysOpenOnHover}
                onChange={(e) => updateEngineConfig({ alwaysOpenOnHover: e.target.checked })}
              />
              Always open on hover
            </label>
            <label className="bnotch-toggle-label">
              <input
                type="checkbox"
                checked={engineConfig.autoReturnDismissed}
                onChange={(e) => updateEngineConfig({ autoReturnDismissed: e.target.checked })}
              />
              Auto-return dismissed
            </label>
            <label className="bnotch-toggle-label">
              <input
                type="checkbox"
                checked={gestureConfig.invertVertical}
                onChange={(e) => updateGestureConfig({ invertVertical: e.target.checked })}
              />
              Invert vertical swipe
            </label>
            <label className="bnotch-toggle-label">
              <input
                type="checkbox"
                checked={gestureConfig.invertHorizontal}
                onChange={(e) => updateGestureConfig({ invertHorizontal: e.target.checked })}
              />
              Invert horizontal swipe
            </label>
          </div>

          <div className="bnotch-plugin-list">
            {allWidgets.map((item, index) => (
              <div key={item.plugin.id} className="bnotch-plugin-row">
                <label className="bnotch-toggle-label">
                  <input
                    type="checkbox"
                    checked={item.enabled}
                    onChange={(e) =>
                      void islandRegistry.setWidgetEnabled(item.plugin.id, e.target.checked)
                    }
                  />
                  {item.plugin.name} ({item.plugin.cellWidth}c)
                </label>

                <div className="bnotch-plugin-schema">
                  {Object.entries(item.plugin.settingsSchema).map(
                    ([key, field]: [string, WidgetSettingField]) => {
                      if (field.type === "boolean") {
                        return (
                          <label key={key} className="bnotch-mini-field">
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
                        return (
                          <label key={key} className="bnotch-mini-field">
                            <span>{field.label}</span>
                            <input
                              type="number"
                              min={field.min}
                              max={field.max}
                              value={Number(item.settings[key] ?? field.default)}
                              onFocus={() => dispatch({ type: "typingLock", locked: true })}
                              onBlur={() => dispatch({ type: "typingLock", locked: false })}
                              onChange={(e) =>
                                void islandRegistry.updateWidgetSetting(
                                  item.plugin.id,
                                  key,
                                  Number(e.target.value),
                                )
                              }
                            />
                          </label>
                        );
                      }
                      return null;
                    },
                  )}
                  <button
                    type="button"
                    className="bnotch-chip-btn"
                    disabled={index === 0}
                    onClick={() => {
                      if (index === 0) return;
                      const ids = allWidgets.map((w) => w.plugin.id);
                      const [moved] = ids.splice(index, 1);
                      ids.splice(index - 1, 0, moved);
                      void islandRegistry.reorderWidgets(ids);
                    }}
                  >
                    Move Left
                  </button>
                </div>
              </div>
            ))}
          </div>
          <div className="bnotch-expanded-credit">{t("app.developedBy")}</div>
        </div>
      ) : (
        <div className="bnotch-widget-grid">
          {enabledWidgets.map((item) => (
            <div
              key={item.plugin.id}
              className="bnotch-widget-cell"
              style={{ gridColumn: `span ${item.plugin.cellWidth}` }}
            >
              {item.plugin.renderExpanded({
                widgetId: item.plugin.id,
                settings: item.settings,
                onUpdateSetting: (key, value) =>
                  void islandRegistry.updateWidgetSetting(item.plugin.id, key, value),
                setTypingLock: (locked) => dispatch({ type: "typingLock", locked }),
              })}
            </div>
          ))}
          <div className="bnotch-expanded-credit bnotch-expanded-credit--grid">
            {t("app.developedBy")}
          </div>
        </div>
      )}
    </div>
  );
}
