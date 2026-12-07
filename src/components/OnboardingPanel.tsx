import { useTranslation } from "react-i18next";
import { useProviderStore } from "../providers/providerStore";
import {
  completeProviderOnboarding,
  openProviderPermissionSettings,
  requestProviderPermission,
  setProviderEnabled,
} from "../providers/useProvider";
import type { PermissionKind, ProviderName } from "../types/generated";

function providerForPermission(kind: PermissionKind): ProviderName {
  switch (kind) {
    case "calendar":
      return "calendar";
    case "notifications":
      return "notifications";
    case "accessibility":
      return "hud";
  }
}

export function OnboardingPanel() {
  const { t } = useTranslation();
  const permissions = useProviderStore((s) => s.permissions);
  const states = useProviderStore((s) => s.states);
  const visiblePermissions = permissions.filter((p) => p.supported_on_current_os);

  const handleEnableAndGrant = async (kind: PermissionKind) => {
    const provider = providerForPermission(kind);
    await setProviderEnabled(provider, true);
    await requestProviderPermission(kind);
  };

  return (
    <div className="bnotch-onboarding-pane" data-testid="bnotch-onboarding-panel">
      <div className="bnotch-onboarding-header">
        <div>
          <div className="bnotch-widget-label">Optional System Permissions</div>
          <div className="bnotch-peek-subtitle">
            BNotch only asks for permissions when you enable the matching feature.
          </div>
        </div>
        <button
          type="button"
          className="bnotch-chip-btn bnotch-chip-btn--primary"
          onClick={() => void completeProviderOnboarding(true)}
        >
          Finish Setup
        </button>
      </div>

      <div className="bnotch-plugin-list">
        {visiblePermissions.map((perm) => {
          const provider = providerForPermission(perm.kind);
          const providerState = states[provider];
          const isEnabled = providerState.kind !== "disabled";

          return (
            <div
              key={perm.kind}
              className="bnotch-plugin-row"
              data-testid={`onboarding-perm-${perm.kind}`}
            >
              <div className="bnotch-onboarding-info">
                <div className="bnotch-widget-label">
                  {perm.title}{" "}
                  <span className="bnotch-peek-badge">{perm.state.replace("_", " ")}</span>
                </div>
                <div className="bnotch-peek-subtitle">{perm.reason}</div>
              </div>

              <div className="bnotch-timer-actions">
                <label className="bnotch-toggle-label">
                  <input
                    type="checkbox"
                    checked={isEnabled}
                    onChange={(e) => void setProviderEnabled(provider, e.target.checked)}
                  />
                  Enable
                </label>
                {perm.state !== "granted" ? (
                  <button
                    type="button"
                    className="bnotch-chip-btn bnotch-chip-btn--primary"
                    onClick={() => void handleEnableAndGrant(perm.kind)}
                  >
                    Grant
                  </button>
                ) : null}
                <button
                  type="button"
                  className="bnotch-chip-btn"
                  onClick={() => void openProviderPermissionSettings(perm.kind)}
                >
                  Settings
                </button>
              </div>
            </div>
          );
        })}
      </div>
      <div className="bnotch-expanded-credit">{t("app.developedBy")}</div>
    </div>
  );
}
