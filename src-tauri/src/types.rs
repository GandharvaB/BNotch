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
