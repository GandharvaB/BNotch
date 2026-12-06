use crate::types::{DisplayInfo, DisplayMode, IslandLayout, LogicalPoint, LogicalRect};

/// Fixed native window logical width (animations never resize the native window).
pub const WINDOW_WIDTH: f64 = 720.0;
/// Fixed native window logical height (animations never resize the native window).
pub const WINDOW_HEIGHT: f64 = 320.0;

/// Simulated pill dimensions on non-notched displays.
pub const SIMULATED_PILL_WIDTH: f64 = 164.0;
pub const SIMULATED_PILL_HEIGHT: f64 = 34.0;
pub const SIMULATED_PILL_TOP_MARGIN: f64 = 8.0;

/// Minimum plausible notch width (in logical px) to avoid degenerate auxiliary rects.
const MIN_NOTCH_WIDTH: f64 = 40.0;

/// Computes the fixed-size window frame and local notch/idle-pill coordinates
/// from OS-agnostic display metrics and optional cursor coordinate for `Active` mode.
pub fn compute_island_layout_with_cursor(
    displays: &[DisplayInfo],
    mode: DisplayMode,
    cursor: Option<LogicalPoint>,
) -> Option<IslandLayout> {
    let target = match mode {
        DisplayMode::Active => cursor
            .and_then(|pt| displays.iter().find(|d| d.bounds.contains(pt)))
            .or_else(|| select_primary_display(displays)),
        DisplayMode::Primary | DisplayMode::All => select_primary_display(displays),
    }?;
    Some(compute_layout_for_display(target))
}

/// Computes the primary/active island layout.
pub fn compute_island_layout(displays: &[DisplayInfo], mode: DisplayMode) -> Option<IslandLayout> {
    compute_island_layout_with_cursor(displays, mode, None)
}

/// Computes fixed-size island layouts for every connected display (`DisplayMode::All`),
/// placing the primary display first.
pub fn compute_all_island_layouts(displays: &[DisplayInfo]) -> Vec<IslandLayout> {
    let mut ordered: Vec<&DisplayInfo> = Vec::with_capacity(displays.len());
    if let Some(primary) = select_primary_display(displays) {
        ordered.push(primary);
        for d in displays {
            if d.id != primary.id {
                ordered.push(d);
            }
        }
    }
    ordered
        .into_iter()
        .map(compute_layout_for_display)
        .collect()
}

fn select_primary_display(displays: &[DisplayInfo]) -> Option<&DisplayInfo> {
    displays
        .iter()
        .find(|d| d.is_primary)
        .or_else(|| displays.first())
}

/// Computes layout for a single normalized display.
pub fn compute_layout_for_display(display: &DisplayInfo) -> IslandLayout {
    let hardware_notch_global = detect_hardware_notch_global(display);

    let window_x = match hardware_notch_global {
        Some(notch) => {
            let notch_center_x = notch.x + notch.width / 2.0;
            notch_center_x - WINDOW_WIDTH / 2.0
        }
        None => display.bounds.x + (display.bounds.width - WINDOW_WIDTH) / 2.0,
    };
    let window_y = display.bounds.y;

    let window_bounds = LogicalRect::new(window_x, window_y, WINDOW_WIDTH, WINDOW_HEIGHT);

    let notch_rect = hardware_notch_global.map(|global_notch| {
        LogicalRect::new(
            global_notch.x - window_x,
            global_notch.y - window_y,
            global_notch.width,
            global_notch.height,
        )
    });

    let idle_pill_rect = match notch_rect {
        Some(notch) => notch,
        None => LogicalRect::new(
            (WINDOW_WIDTH - SIMULATED_PILL_WIDTH) / 2.0,
            SIMULATED_PILL_TOP_MARGIN,
            SIMULATED_PILL_WIDTH,
            SIMULATED_PILL_HEIGHT,
        ),
    };

    IslandLayout {
        display_id: display.id.clone(),
        window_bounds,
        screen_bounds: display.bounds,
        notch_rect,
        idle_pill_rect,
        scale_factor: display.scale_factor,
        has_hardware_notch: notch_rect.is_some(),
    }
}

/// Derives the global top-left logical rectangle of the hardware notch from
/// `safe_area_top` and `aux_top_left` / `aux_top_right` if all indicate a notch.
fn detect_hardware_notch_global(display: &DisplayInfo) -> Option<LogicalRect> {
    if display.safe_area_top <= 0.0 {
        return None;
    }

    let left = display.aux_top_left?;
    let right = display.aux_top_right?;
    let notch_left = left.right();
    let notch_right = right.x;
    let notch_width = notch_right - notch_left;

    if notch_width < MIN_NOTCH_WIDTH {
        return None;
    }

    Some(LogicalRect::new(
        notch_left,
        display.bounds.y,
        notch_width,
        display.safe_area_top,
    ))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::types::LogicalPoint;

    fn approx_eq(a: f64, b: f64) -> bool {
        (a - b).abs() < 1e-6
    }

    #[test]
    fn notched_macbook_fixture_docks_over_notch() {
        // 14" MacBook Pro logical 1512x982, 2x scale, 38pt notch, ~180pt wide.
        let display = DisplayInfo {
            id: "builtin-retina".into(),
            is_primary: true,
            bounds: LogicalRect::new(0.0, 0.0, 1512.0, 982.0),
            scale_factor: 2.0,
            safe_area_top: 38.0,
            aux_top_left: Some(LogicalRect::new(0.0, 0.0, 666.0, 38.0)),
            aux_top_right: Some(LogicalRect::new(846.0, 0.0, 666.0, 38.0)),
        };

        let layout = compute_island_layout(&[display], DisplayMode::Primary).unwrap();
        assert!(layout.has_hardware_notch);
        // Notch center is 756.0 -> window_x = 756 - 360 = 396.0
        assert!(approx_eq(layout.window_bounds.x, 396.0));
        assert!(approx_eq(layout.window_bounds.y, 0.0));
        assert!(approx_eq(layout.window_bounds.width, 720.0));
        assert!(approx_eq(layout.window_bounds.height, 320.0));

        let notch = layout.notch_rect.expect("notch rect should exist");
        // Local x = 666 - 396 = 270.0, width = 180.0, height = 38.0
        assert!(approx_eq(notch.x, 270.0));
        assert!(approx_eq(notch.y, 0.0));
        assert!(approx_eq(notch.width, 180.0));
        assert!(approx_eq(notch.height, 38.0));
        assert_eq!(layout.idle_pill_rect, notch);
    }

    #[test]
    fn no_notch_display_fixture_places_top_center_pill() {
        let display = DisplayInfo {
            id: "dell-1080p".into(),
            is_primary: true,
            bounds: LogicalRect::new(0.0, 0.0, 1920.0, 1080.0),
            scale_factor: 1.0,
            safe_area_top: 0.0,
            aux_top_left: None,
            aux_top_right: None,
        };

        let layout = compute_island_layout(&[display], DisplayMode::Primary).unwrap();
        assert!(!layout.has_hardware_notch);
        assert!(layout.notch_rect.is_none());
        // (1920 - 720) / 2 = 600.0
        assert!(approx_eq(layout.window_bounds.x, 600.0));
        assert!(approx_eq(layout.window_bounds.y, 0.0));
        // Idle pill centered inside 720px window: (720 - 164) / 2 = 278.0
        assert!(approx_eq(layout.idle_pill_rect.x, 278.0));
        assert!(approx_eq(
            layout.idle_pill_rect.y,
            SIMULATED_PILL_TOP_MARGIN
        ));
        assert!(approx_eq(layout.idle_pill_rect.width, SIMULATED_PILL_WIDTH));
        assert!(approx_eq(
            layout.idle_pill_rect.height,
            SIMULATED_PILL_HEIGHT
        ));
    }

    #[test]
    fn hidpi_scaled_display_fixture_uses_logical_coordinates() {
        // 3840x2160 physical @ 200% (scale 2.0) => 1920x1080 logical;
        // 2560x1440 physical @ 150% (scale 1.5) => 1706.6667x960 logical.
        let display = DisplayInfo {
            id: "win-hidpi-150".into(),
            is_primary: true,
            bounds: LogicalRect::new(0.0, 0.0, 2560.0 / 1.5, 1440.0 / 1.5),
            scale_factor: 1.5,
            safe_area_top: 0.0,
            aux_top_left: None,
            aux_top_right: None,
        };

        let layout = compute_island_layout(&[display], DisplayMode::Primary).unwrap();
        let expected_x = ((2560.0 / 1.5) - 720.0) / 2.0;
        assert!(approx_eq(layout.window_bounds.x, expected_x));
        assert!(approx_eq(layout.scale_factor, 1.5));
        assert!(approx_eq(layout.window_bounds.width, 720.0));
        assert!(approx_eq(layout.window_bounds.height, 320.0));
    }

    #[test]
    fn multi_monitor_fixture_selects_primary_regardless_of_order() {
        let secondary = DisplayInfo {
            id: "external-4k".into(),
            is_primary: false,
            bounds: LogicalRect::new(1512.0, -200.0, 2560.0, 1440.0),
            scale_factor: 1.0,
            safe_area_top: 0.0,
            aux_top_left: None,
            aux_top_right: None,
        };
        let primary = DisplayInfo {
            id: "builtin-primary".into(),
            is_primary: true,
            bounds: LogicalRect::new(0.0, 0.0, 1512.0, 982.0),
            scale_factor: 2.0,
            safe_area_top: 38.0,
            aux_top_left: Some(LogicalRect::new(0.0, 0.0, 666.0, 38.0)),
            aux_top_right: Some(LogicalRect::new(846.0, 0.0, 666.0, 38.0)),
        };

        let layout = compute_island_layout(&[secondary, primary], DisplayMode::Primary).unwrap();
        assert_eq!(layout.display_id, "builtin-primary");
        assert!(layout.has_hardware_notch);
        assert!(approx_eq(layout.window_bounds.x, 396.0));
    }

    #[test]
    fn negative_origin_display_fixture_centers_accurately() {
        // Primary display positioned at negative global coordinates (e.g., to the left & above).
        let display = DisplayInfo {
            id: "left-negative-origin".into(),
            is_primary: true,
            bounds: LogicalRect::new(-1920.0, -240.0, 1920.0, 1080.0),
            scale_factor: 1.0,
            safe_area_top: 32.0,
            aux_top_left: Some(LogicalRect::new(-1920.0, -240.0, 860.0, 32.0)),
            aux_top_right: Some(LogicalRect::new(-860.0, -240.0, 860.0, 32.0)),
        };

        let layout = compute_island_layout(&[display], DisplayMode::Primary).unwrap();
        // Notch spans [-1060, -860], center = -960. Window X = -960 - 360 = -1320.
        assert!(approx_eq(layout.window_bounds.x, -1320.0));
        assert!(approx_eq(layout.window_bounds.y, -240.0));
        let notch = layout.notch_rect.unwrap();
        assert!(approx_eq(notch.x, 260.0));
        assert!(approx_eq(notch.width, 200.0));
        assert!(approx_eq(notch.height, 32.0));
        assert!(layout.window_bounds.contains(LogicalPoint {
            x: -960.0,
            y: -220.0
        }));
    }

    #[test]
    fn empty_displays_returns_none() {
        assert!(compute_island_layout(&[], DisplayMode::Primary).is_none());
    }

    #[test]
    fn active_and_all_display_modes_route_and_enumerate_screens() {
        let primary = DisplayInfo {
            id: "primary".into(),
            is_primary: true,
            bounds: LogicalRect::new(0.0, 0.0, 1440.0, 900.0),
            scale_factor: 2.0,
            safe_area_top: 0.0,
            aux_top_left: None,
            aux_top_right: None,
        };
        let external = DisplayInfo {
            id: "external".into(),
            is_primary: false,
            bounds: LogicalRect::new(1440.0, 0.0, 2560.0, 1440.0),
            scale_factor: 1.0,
            safe_area_top: 0.0,
            aux_top_left: None,
            aux_top_right: None,
        };
        let list = [external.clone(), primary.clone()];

        let active_on_ext = compute_island_layout_with_cursor(
            &list,
            DisplayMode::Active,
            Some(LogicalPoint {
                x: 2000.0,
                y: 300.0,
            }),
        )
        .unwrap();
        assert_eq!(active_on_ext.display_id, "external");

        let all = compute_all_island_layouts(&list);
        assert_eq!(all.len(), 2);
        assert_eq!(all[0].display_id, "primary");
        assert_eq!(all[1].display_id, "external");
    }
}
