export type IslandState = "idle" | "compact" | "expanded";

export type DisplayMode = "primary" | "active" | "all";

export interface LogicalRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface IslandLayout {
  display_id: string;
  window_bounds: LogicalRect;
  screen_bounds: LogicalRect;
  notch_rect: LogicalRect | null;
  idle_pill_rect: LogicalRect;
  scale_factor: number;
  has_hardware_notch: boolean;
}

export type GlassTier = "A" | "B" | "C";

export interface GlassCapabilities {
  native: boolean;
  tier: GlassTier;
  os: string;
  reduce_transparency: boolean;
  increase_contrast: boolean;
  reduce_motion: boolean;
}

export interface GlassRegionConfig {
  enabled: boolean;
  bounds: LogicalRect | null;
  corner_radius: number;
  is_dark: boolean;
}
