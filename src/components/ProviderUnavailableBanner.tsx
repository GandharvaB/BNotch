import type { PermissionKind } from "../types/generated";

export interface ProviderUnavailableBannerProps {
  title: string;
  reason: string;
  fixHint: string;
  permission?: PermissionKind | null;
  onRequestPermission?: (kind: PermissionKind) => void;
  onOpenSettings?: (kind: PermissionKind) => void;
  onRetry?: () => void;
}

export function ProviderUnavailableBanner({
  title,
  reason,
  fixHint,
  permission,
  onRequestPermission,
  onOpenSettings,
  onRetry,
}: ProviderUnavailableBannerProps) {
  return (
    <div
      className="bnotch-unavailable-banner"
      role="status"
      data-testid="provider-unavailable-banner"
    >
      <div className="bnotch-unavailable-title">{title}</div>
      <div className="bnotch-unavailable-reason" data-testid="provider-unavailable-reason">
        {reason}
      </div>
      <div className="bnotch-unavailable-hint" data-testid="provider-unavailable-fix-hint">
        {fixHint}
      </div>
      <div className="bnotch-timer-actions">
        {permission && onRequestPermission ? (
          <button
            type="button"
            className="bnotch-chip-btn bnotch-chip-btn--primary"
            onClick={() => onRequestPermission(permission)}
          >
            Grant Access
          </button>
        ) : null}
        {permission && onOpenSettings ? (
          <button
            type="button"
            className="bnotch-chip-btn"
            onClick={() => onOpenSettings(permission)}
          >
            Open OS Settings
          </button>
        ) : null}
        {onRetry ? (
          <button type="button" className="bnotch-chip-btn" onClick={onRetry}>
            Retry
          </button>
        ) : null}
      </div>
    </div>
  );
}
