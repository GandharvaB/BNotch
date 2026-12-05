import { useProvider } from "../providers/useProvider";
import { ProviderUnavailableBanner } from "./ProviderUnavailableBanner";

export function NotificationsCard() {
  const {
    data,
    unavailable,
    isDisabled,
    isUnsupported,
    setEnabled,
    requestPermission,
    openSettings,
    refresh,
  } = useProvider("notifications");

  // Strict Prompt 3 requirement: hide Windows-only notifications completely on macOS / Unsupported.
  if (isUnsupported) {
    return null;
  }

  if (isDisabled) {
    return (
      <div className="bnotch-widget-card" data-testid="notifications-widget-disabled">
        <div className="bnotch-widget-header">
          <span className="bnotch-widget-label">Notifications</span>
        </div>
        <div className="bnotch-peek-subtitle">
          Allow Notification Access on Windows 11 to mirror alerts here.
        </div>
        <button
          type="button"
          className="bnotch-chip-btn bnotch-chip-btn--primary"
          onClick={() => void setEnabled(true)}
        >
          Enable Notifications
        </button>
      </div>
    );
  }

  if (unavailable) {
    return (
      <div className="bnotch-widget-card" data-testid="notifications-widget-unavailable">
        <ProviderUnavailableBanner
          title="Notifications Unavailable"
          reason={unavailable.reason}
          fixHint={unavailable.fix_hint}
          permission={unavailable.permission}
          onRequestPermission={(kind) => void requestPermission(kind)}
          onOpenSettings={(kind) => void openSettings(kind)}
          onRetry={() => void refresh()}
        />
      </div>
    );
  }

  const items = (data?.items ?? []).slice(0, 3);

  return (
    <div className="bnotch-widget-card" data-testid="notifications-widget-card">
      <div className="bnotch-widget-header">
        <span className="bnotch-widget-label">Notifications</span>
        <span className="bnotch-peek-badge">{items.length}</span>
      </div>
      {items.length === 0 ? (
        <div className="bnotch-peek-subtitle">All caught up.</div>
      ) : (
        <div className="bnotch-calendar-list">
          {items.map((item) => (
            <div key={item.id} className="bnotch-calendar-row">
              <div className="bnotch-calendar-row-main">
                <span className="bnotch-calendar-title bnotch-truncate">
                  {item.app_name}: {item.title}
                </span>
                <span className="bnotch-peek-subtitle bnotch-truncate">{item.body}</span>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
