import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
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
}): Promise<UnlistenFn[]> {
  if (!isTauriRuntime()) {
    return [];
  }
  const unlisteners = await Promise.all([
    listen<IslandLayout>("island://layout", (event) => handlers.onLayout(event.payload)),
    listen<boolean>("island://visibility", (event) => handlers.onVisibility(event.payload)),
    listen("island://settings-stub", () => handlers.onSettingsStub()),
    listen<GlassCapabilities>("island://glass-capabilities", (event) =>
      handlers.onGlassCapabilities(event.payload),
    ),
  ]);
  return unlisteners;
}
