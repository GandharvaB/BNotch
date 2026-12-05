use crate::platform::{PlatformBackend, PlatformProviders};
use crate::provider_types::{PermissionDescriptor, PermissionKind, PermissionState};

/// Queries OS-agnostic permission state descriptors for onboarding and settings UI.
/// Never triggers an OS prompt on read.
pub async fn describe_permissions(providers: &PlatformProviders) -> Vec<PermissionDescriptor> {
    let cal_state = providers.calendar.permission_state().await;
    let notif_state = providers.notifications.permission_state().await;
    let hud_state = providers.hud.permission_state().await;

    vec![
        PermissionDescriptor {
            kind: PermissionKind::Calendar,
            state: cal_state,
            title: "Calendar Access".into(),
            reason: "Shows upcoming meetings and \"starting soon\" alerts in the Dynamic Island.".into(),
            fix_hint: "Open Privacy & Security -> Calendars (macOS) or add an .ics subscription URL (Windows).".into(),
            supported_on_current_os: cal_state != PermissionState::Unsupported,
        },
        PermissionDescriptor {
            kind: PermissionKind::Notifications,
            state: notif_state,
            title: "Notifications Listener".into(),
            reason: "Displays incoming Windows toast notifications inside BNotch.".into(),
            fix_hint: "Enable notification listener access in Windows Settings -> Privacy -> Notifications.".into(),
            supported_on_current_os: notif_state != PermissionState::Unsupported,
        },
        PermissionDescriptor {
            kind: PermissionKind::Accessibility,
            state: hud_state,
            title: "Volume & Brightness HUD (Stretch Goal)".into(),
            reason: "Allows macOS Accessibility hooks for future system HUD replacement.".into(),
            fix_hint: "Enable BNotch in System Settings -> Privacy & Security -> Accessibility.".into(),
            supported_on_current_os: hud_state != PermissionState::Unsupported,
        },
    ]
}

pub async fn request_permission_for_kind(
    providers: &PlatformProviders,
    kind: PermissionKind,
) -> PermissionState {
    match kind {
        PermissionKind::Calendar => providers.calendar.request_permission().await,
        PermissionKind::Notifications => providers.notifications.request_permission().await,
        PermissionKind::Accessibility => providers.hud.request_permission().await,
    }
}

pub fn open_os_permission_settings(
    backend: &dyn PlatformBackend,
    kind: PermissionKind,
) -> Result<(), String> {
    backend.open_permission_settings(kind)
}
