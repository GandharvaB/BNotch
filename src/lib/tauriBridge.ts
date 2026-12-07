import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import type { PermissionState } from "../types/generated";
import type {
  DisplayMode,
  GlassCapabilities,
  GlassRegionConfig,
  IslandLayout,
  LogicalRect,
} from "../types/island";

export const FALLBACK_LAYOUT: IslandLayout = {
  display_id: "browser-preview",
  window_bounds: { x: 360, y: 0, width: 720, height: 320 },
  screen_bounds: { x: 0, y: 0, width: 1440, height: 900 },
  notch_rect: null,
  idle_pill_rect: { x: 278, y: 8, width: 164, height: 34 },
  scale_factor: 2,
  has_hardware_notch: false,
};

export const FALLBACK_GLASS_CAPABILITIES: GlassCapabilities = {
  native: false,
  tier: "C",
  os: "browser",
  reduce_transparency: false,
  increase_contrast: false,
  reduce_motion: false,
};

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export async function reportHitRect(rect: LogicalRect | null): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("set_hit_rect", { rect });
}

export async function setNativeGlassRegion(config: GlassRegionConfig): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("set_glass_region", { config });
}

export async function setKeyboardFocusAllowed(allowed: boolean): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("set_keyboard_focus_allowed", { allowed });
}

export async function openSettingsWindow(): Promise<void> {
  if (!isTauriRuntime()) {
    if (typeof window !== "undefined") {
      window.open("/settings", "bnotch-settings", "width=880,height=640");
    }
    return;
  }
  await invoke("open_settings_window");
}

export async function fetchCameraPermissionState(): Promise<PermissionState> {
  if (!isTauriRuntime()) {
    return "not_determined";
  }
  return invoke<PermissionState>("get_camera_permission");
}

export async function requestNativeCameraPermission(): Promise<PermissionState> {
  if (!isTauriRuntime()) {
    return "granted";
  }
  return invoke<PermissionState>("request_camera_permission");
}

export async function openCameraSettings(): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("open_camera_settings");
}

export async function fetchGlassCapabilities(): Promise<GlassCapabilities> {
  if (!isTauriRuntime()) {
    return FALLBACK_GLASS_CAPABILITIES;
  }
  return invoke<GlassCapabilities>("glass_capabilities");
}

export async function fetchIslandLayout(): Promise<IslandLayout> {
  if (!isTauriRuntime()) {
    return FALLBACK_LAYOUT;
  }
  const layout = await invoke<IslandLayout | null>("get_island_layout");
  return layout ?? FALLBACK_LAYOUT;
}

export async function fetchDisplayMode(): Promise<DisplayMode> {
  if (!isTauriRuntime()) {
    return "primary";
  }
  return invoke<DisplayMode>("get_display_mode");
}

export async function subscribeIslandEvents(handlers: {
  onLayout: (layout: IslandLayout) => void;
  onVisibility: (visible: boolean) => void;
  onSettingsStub: () => void;
  onGlassCapabilities: (caps: GlassCapabilities) => void;
  onToggleHotkey?: () => void;
  onExternalDrag?: (active: boolean) => void;
  onNativeDrop?: (paths: string[], logicalX: number, logicalY: number) => void;
  onNativeDragLeave?: () => void;
}): Promise<UnlistenFn[]> {
  if (!isTauriRuntime()) {
    return [];
  }
  const listeners = await Promise.all([
    listen<IslandLayout>("island://layout", (event) => handlers.onLayout(event.payload)),
    listen<boolean>("island://visibility", (event) => handlers.onVisibility(event.payload)),
    listen("island://settings-stub", () => handlers.onSettingsStub()),
    listen<GlassCapabilities>("island://glass-capabilities", (event) =>
      handlers.onGlassCapabilities(event.payload),
    ),
    listen("island://toggle-hotkey", () => handlers.onToggleHotkey?.()),
    listen<boolean>("island://external-drag", (event) => handlers.onExternalDrag?.(event.payload)),
  ]);

  try {
    const scale = typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1;
    const unlistenDrag = await getCurrentWebview().onDragDropEvent((event) => {
      if (event.payload.type === "enter") {
        handlers.onExternalDrag?.(true);
      } else if (event.payload.type === "leave") {
        handlers.onExternalDrag?.(false);
        handlers.onNativeDragLeave?.();
      } else if (event.payload.type === "drop") {
        handlers.onExternalDrag?.(false);
        handlers.onNativeDrop?.(
          event.payload.paths,
          event.payload.position.x / scale,
          event.payload.position.y / scale,
        );
      }
    });
    return [...listeners, unlistenDrag];
  } catch {
    return listeners;
  }
}
