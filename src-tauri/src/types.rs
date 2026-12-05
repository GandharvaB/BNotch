use serde::{Deserialize, Serialize};

/// 2D point in logical display/window coordinates (top-left origin).
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct LogicalPoint {
    pub x: f64,
    pub y: f64,
}

/// 2D size in logical pixels.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct LogicalSize {
    pub width: f64,
    pub height: f64,
}

/// Axis-aligned rectangle in logical coordinates (top-left origin).
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct LogicalRect {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

impl LogicalRect {
    pub const fn new(x: f64, y: f64, width: f64, height: f64) -> Self {
        Self {
            x,
            y,
            width,
            height,
        }
    }

    pub fn right(&self) -> f64 {
        self.x + self.width
    }

    pub fn bottom(&self) -> f64 {
        self.y + self.height
    }

    /// Returns true when `point` lies inside `[x, x + width] x [y, y + height]`.
    pub fn contains(&self, point: LogicalPoint) -> bool {
        self.width > 0.0
            && self.height > 0.0
            && point.x >= self.x
            && point.x <= self.right()
            && point.y >= self.y
            && point.y <= self.bottom()
    }
}

/// OS-agnostic display descriptor normalized to top-left global logical coordinates.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct DisplayInfo {
    pub id: String,
    pub is_primary: bool,
    pub bounds: LogicalRect,
    pub scale_factor: f64,
    pub safe_area_top: f64,
    pub aux_top_left: Option<LogicalRect>,
    pub aux_top_right: Option<LogicalRect>,
}

/// Persisted display targeting mode (`primary` implemented in Prompt 1).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum DisplayMode {
    #[default]
    Primary,
    Active,
    All,
}

/// Computed placement for the fixed-size native island window and its local landmarks.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct IslandLayout {
    pub display_id: String,
    pub window_bounds: LogicalRect,
    pub screen_bounds: LogicalRect,
    pub notch_rect: Option<LogicalRect>,
    pub idle_pill_rect: LogicalRect,
    pub scale_factor: f64,
    pub has_hardware_notch: bool,
}

/// Liquid glass rendering tier returned by `glass_capabilities`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum GlassTier {
    /// macOS 26+ native `NSGlassEffectView` behind webview.
    A,
    /// Windows 11 DWM Acrylic + Chromium SVG `feDisplacementMap` refraction.
    B,
    /// Solid translucent fallback (older OS or Reduce Transparency enabled).
    C,
}

/// Native liquid glass support and active OS accessibility preferences.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct GlassCapabilities {
    pub native: bool,
    pub tier: GlassTier,
    pub os: String,
    pub reduce_transparency: bool,
    pub increase_contrast: bool,
    pub reduce_motion: bool,
}

/// Window-local geometry for native glass backdrops (hidden/disabled when idle).
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct GlassRegionConfig {
    pub enabled: bool,
    pub bounds: Option<LogicalRect>,
    pub corner_radius: f64,
    pub is_dark: bool,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn glass_capabilities_serializes_expected_shape() {
        let caps = GlassCapabilities {
            native: true,
            tier: GlassTier::A,
            os: "macOS 26.0.0".into(),
            reduce_transparency: false,
            increase_contrast: true,
            reduce_motion: false,
        };
        let json = serde_json::to_value(&caps).expect("serialize capabilities");
        assert_eq!(json["native"], true);
        assert_eq!(json["tier"], "A");
        assert_eq!(json["increase_contrast"], true);
    }

    #[test]
    fn glass_region_config_roundtrips() {
        let cfg = GlassRegionConfig {
            enabled: true,
            bounds: Some(LogicalRect::new(80.0, 8.0, 560.0, 228.0)),
            corner_radius: 26.0,
            is_dark: true,
        };
        let raw = serde_json::to_string(&cfg).expect("serialize region");
        let parsed: GlassRegionConfig = serde_json::from_str(&raw).expect("deserialize region");
        assert_eq!(parsed, cfg);
    }
}
