use std::sync::{Arc, Condvar, Mutex};
use std::time::Duration;

use tauri::{Emitter, WebviewWindow};

use crate::platform::PlatformBackend;
use crate::types::{LogicalPoint, LogicalRect};

/// Active polling period capped at 60 Hz (~16.67 ms), only used while cursor is
/// inside the fixed `720x320` window bounds.
const ACTIVE_POLL_INTERVAL: Duration = Duration::from_micros(16_667);

/// Coarse boundary-entry check used only on platforms without an event-driven
/// global mouse-move wakeups (Windows).
const COARSE_WAKE_INTERVAL: Duration = Duration::from_millis(100);

const DROP_BAND_HEIGHT_PX: f64 = 150.0;

#[derive(Debug, Clone)]
struct HitTestState {
    window_bounds: LogicalRect,
    hit_rect_local: Option<LogicalRect>,
    is_visible: bool,
    ignoring_cursor: bool,
    external_drag_active: bool,
}

/// Pure hit-testing evaluation returning `(cursor_in_window, should_ignore_cursor)`
/// taking active external top-drag wake into account.
pub fn evaluate_should_ignore_with_drag(
    is_visible: bool,
    window_bounds: LogicalRect,
    hit_rect_local: Option<LogicalRect>,
    cursor: Option<LogicalPoint>,
    external_drag_active: bool,
) -> (bool, bool) {
    let Some(cursor_pt) = cursor else {
        return (false, true);
    };

    if !window_bounds.contains(cursor_pt) {
        return (false, true);
    }

    if !is_visible {
        return (true, true);
    }

    if external_drag_active && cursor_pt.y <= window_bounds.y + DROP_BAND_HEIGHT_PX {
        return (true, false);
    }

    let Some(local) = hit_rect_local else {
        return (true, true);
    };

    let global_hit = LogicalRect::new(
        window_bounds.x + local.x,
        window_bounds.y + local.y,
        local.width,
        local.height,
    );

    let inside_hit = global_hit.contains(cursor_pt);
    (true, !inside_hit)
}

/// Returns whether polling `is_external_drag_near_top` is needed for this tick.
/// Only polls while click-through (`ignoring_cursor`) or maintaining an active
/// polled drag, so button presses inside an interactive hit rect cannot hijack
/// into the external Drop Area.
pub fn should_poll_external_drag(
    is_visible: bool,
    ignoring_cursor: bool,
    external_drag_active: bool,
) -> bool {
    is_visible && (ignoring_cursor || external_drag_active)
}

/// Pure hit-testing evaluation returning `(cursor_in_window, should_ignore_cursor)`.
pub fn evaluate_should_ignore(
    is_visible: bool,
    window_bounds: LogicalRect,
    hit_rect_local: Option<LogicalRect>,
    cursor: Option<LogicalPoint>,
) -> (bool, bool) {
    evaluate_should_ignore_with_drag(is_visible, window_bounds, hit_rect_local, cursor, false)
}

pub struct HitTestController {
    state: Arc<Mutex<HitTestState>>,
    wake: Arc<(Mutex<bool>, Condvar)>,
    backend: Arc<dyn PlatformBackend>,
}

impl HitTestController {
    pub fn new(initial_bounds: LogicalRect, backend: Arc<dyn PlatformBackend>) -> Arc<Self> {
        Arc::new(Self {
            state: Arc::new(Mutex::new(HitTestState {
                window_bounds: initial_bounds,
                hit_rect_local: None,
                is_visible: true,
                ignoring_cursor: true,
                external_drag_active: false,
            })),
            wake: Arc::new((Mutex::new(false), Condvar::new())),
            backend,
        })
    }

    pub fn start(&self, window: WebviewWindow) -> Result<(), String> {
        // Start collapsed/click-through until the frontend mounts and reports its pill rect.
        let _ = window.set_ignore_cursor_events(true);
        let _ = self.backend.reapply_styles_after_cursor_toggle(&window);

        let state = self.state.clone();
        let wake = self.wake.clone();
        let backend = self.backend.clone();

        std::thread::Builder::new()
            .name("bnotch-hit-test".into())
            .spawn(move || {
                loop {
                    let (in_window, is_visible) = Self::tick(&state, &backend, &window);

                    if in_window && is_visible {
                        // Active 60 Hz polling strictly while cursor is inside window bounds.
                        std::thread::sleep(ACTIVE_POLL_INTERVAL);
                    } else {
                        let (lock, cvar) = &*wake;
                        if let Ok(mut pending) = lock.lock() {
                            if !*pending {
                                if backend.needs_coarse_cursor_wake() && is_visible {
                                    let (guard, _) = cvar
                                        .wait_timeout(pending, COARSE_WAKE_INTERVAL)
                                        .unwrap_or_else(|e| e.into_inner());
                                    pending = guard;
                                } else {
                                    pending = cvar.wait(pending).unwrap_or_else(|e| e.into_inner());
                                }
                            }
                            *pending = false;
                        }
                    }
                }
            })
            .map_err(|e| format!("failed to spawn hit-test thread: {e}"))?;

        Ok(())
    }

    fn tick(
        state: &Arc<Mutex<HitTestState>>,
        backend: &Arc<dyn PlatformBackend>,
        window: &WebviewWindow,
    ) -> (bool, bool) {
        let snapshot = match state.lock() {
            Ok(guard) => guard.clone(),
            Err(_) => return (false, false),
        };

        let cursor = backend.cursor_position();
        let drag_active = if should_poll_external_drag(
            snapshot.is_visible,
            snapshot.ignoring_cursor,
            snapshot.external_drag_active,
        ) {
            backend.is_external_drag_near_top(snapshot.window_bounds)
        } else {
            false
        };
        let (in_window, should_ignore) = evaluate_should_ignore_with_drag(
            snapshot.is_visible,
            snapshot.window_bounds,
            snapshot.hit_rect_local,
            cursor,
            drag_active,
        );

        if drag_active != snapshot.external_drag_active {
            if let Ok(mut guard) = state.lock() {
                if guard.external_drag_active != drag_active {
                    guard.external_drag_active = drag_active;
                    let _ = window.emit("island://external-drag", drag_active);
                }
            }
        }

        if should_ignore != snapshot.ignoring_cursor {
            if let Ok(mut guard) = state.lock() {
                if guard.ignoring_cursor != should_ignore {
                    let _ = window.set_ignore_cursor_events(should_ignore);
                    let _ = backend.reapply_styles_after_cursor_toggle(window);
                    guard.ignoring_cursor = should_ignore;
                }
            }
        }

        (in_window, snapshot.is_visible)
    }

    pub fn wake(&self) {
        let (lock, cvar) = &*self.wake;
        if let Ok(mut pending) = lock.lock() {
            *pending = true;
            cvar.notify_one();
        }
    }

    pub fn set_hit_rect(&self, rect: Option<LogicalRect>) {
        if let Ok(mut guard) = self.state.lock() {
            guard.hit_rect_local = rect;
        }
        self.wake();
    }

    pub fn set_window_bounds(&self, bounds: LogicalRect) {
        if let Ok(mut guard) = self.state.lock() {
            guard.window_bounds = bounds;
        }
        self.wake();
    }

    pub fn set_visible(&self, visible: bool) -> bool {
        if let Ok(mut guard) = self.state.lock() {
            guard.is_visible = visible;
        }
        self.wake();
        visible
    }

    pub fn is_visible(&self) -> bool {
        self.state.lock().map(|g| g.is_visible).unwrap_or(true)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cursor_outside_window_always_ignores_and_reports_outside() {
        let win = LogicalRect::new(400.0, 0.0, 720.0, 320.0);
        let hit = Some(LogicalRect::new(280.0, 8.0, 160.0, 34.0));
        assert_eq!(
            evaluate_should_ignore(true, win, hit, Some(LogicalPoint { x: 100.0, y: 10.0 })),
            (false, true)
        );
    }

    #[test]
    fn cursor_inside_window_outside_hit_rect_ignores() {
        let win = LogicalRect::new(400.0, 0.0, 720.0, 320.0);
        let hit = Some(LogicalRect::new(280.0, 8.0, 160.0, 34.0));
        assert_eq!(
            evaluate_should_ignore(true, win, hit, Some(LogicalPoint { x: 450.0, y: 20.0 })),
            (true, true)
        );
    }

    #[test]
    fn cursor_inside_hit_rect_captures_events() {
        let win = LogicalRect::new(400.0, 0.0, 720.0, 320.0);
        let hit = Some(LogicalRect::new(280.0, 8.0, 160.0, 34.0));
        // Global hit rect is [680..840] x [8..42]
        assert_eq!(
            evaluate_should_ignore(true, win, hit, Some(LogicalPoint { x: 750.0, y: 24.0 })),
            (true, false)
        );
    }

    #[test]
    fn hidden_island_forces_click_through_even_inside_hit_rect() {
        let win = LogicalRect::new(400.0, 0.0, 720.0, 320.0);
        let hit = Some(LogicalRect::new(280.0, 8.0, 160.0, 34.0));
        assert_eq!(
            evaluate_should_ignore(false, win, hit, Some(LogicalPoint { x: 750.0, y: 24.0 })),
            (true, true)
        );
    }

    #[test]
    fn external_drag_near_top_wakes_wider_drop_target() {
        let win = LogicalRect::new(400.0, 0.0, 720.0, 320.0);
        let hit = Some(LogicalRect::new(280.0, 8.0, 160.0, 34.0));
        // Cursor is outside idle pill (450, 40) -> normally ignored, but drag active wakes it!
        assert_eq!(
            evaluate_should_ignore_with_drag(
                true,
                win,
                hit,
                Some(LogicalPoint { x: 450.0, y: 40.0 }),
                true
            ),
            (true, false)
        );
    }

    #[test]
    fn internal_clicks_do_not_poll_external_drag_when_already_interactive() {
        assert!(!should_poll_external_drag(true, false, false));
        assert!(should_poll_external_drag(true, true, false));
        assert!(should_poll_external_drag(true, false, true));
        assert!(!should_poll_external_drag(false, true, true));
    }
}
