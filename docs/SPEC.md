# BNotch Specification

## 1. Product Scope

**BNotch** is a free, open-source Dynamic Island desktop companion for **macOS 14+** and **Windows 11** (Windows 10 best-effort) featuring a liquid glass aesthetic.

- **On notched MacBooks:** BNotch docks cleanly over the hardware camera notch, using `NSScreen` safe area and auxiliary top-left / top-right metrics to align horizontally and vertically.
- **On non-notched displays (macOS non-notched / external displays & Windows):** BNotch renders a simulated top-center pill flush with the upper edge of the primary display.
- **Originality:** All code, geometry, motion curves, copy, and vector/raster assets are original work.

---

## 2. The Three Island States

| State | Visual Form | Interaction | Target Prompt |
| --- | --- | --- | --- |
| **Idle** | Minimal black/glass pill docked over the notch or top-center (`~160x34` logical px when simulated; notch-matched on notched Macs). | Passive; click-through everywhere outside the pill rect. Hovering/clicking enters active states. | Prompt 1 (stub), Prompt 2 (glass) |
| **Compact** | Horizontally/vertically expanded live-activity capsule flanking the notch or top-center. | Glanceable status (media, timer, active indicator) with quick hover/click affordances. | Prompt 2 & Prompt 3 |
| **Expanded** | Rounded glass widget panel (`max 720x320` fixed native canvas) dropping below the top edge. | Interactive controls, media scrubber, widgets, and quick settings access. | Prompt 2 & Prompt 4 |

> **Fixed Window Invariant:** The underlying Tauri WebviewWindow remains a fixed `720x320` logical pixels in all three states (plus hidden/collapsed). Collapsing never resizes or hides the native window; instead, the frontend renders transparent pixels and Rust sets `ignore_cursor_events = true`.

---

## 3. Five Prompt Milestones

1. **Prompt 1 — Shell, Platform Traits & Positioning (Current):**
   - Repo scaffold, `SPEC.md`, `AGENTS.md`, MIT `LICENSE`, CI (`macos-latest` + `windows-latest`).
   - `PlatformBackend` trait in `src-tauri/src/platform/{mod,macos,windows}.rs`.
   - Pure-Rust positioning math with unit-test fixtures (notch, no-notch, HiDPI, multi-monitor, negative-origin).
   - Fixed `720x320` transparent, non-activating, always-on-top shell hidden from Dock/Cmd-Tab/Taskbar/Alt-Tab.
   - Selective click-through (`set_hit_rect` + bounded `<= 60 Hz` poller active only inside window bounds + Windows extended style re-application).
   - System tray (`Show/Hide`, `Settings` stub, `Launch at login` via `tauri-plugin-autostart`, `Quit`) and persisted `display` setting (`primary | active | all`) via `tauri-plugin-store` (`primary` implemented).
   - Minimal React + `motion` hover pill stub + dev-only debug overlay (`screen rect`, `notch rect`, `hit rect`).
2. **Prompt 2 — Liquid Glass & Morphing Engine:**
   - Spring state machine (`idle` <-> `compact` <-> `expanded`), macOS 26+ native glass hookup with fallback translucent CSS/SVG refraction layers for macOS 14–25 and Windows 11.
3. **Prompt 3 — Live Activity Adapters:**
   - Now Playing / media session integration, timers, and system/clipboard/audio cues in `compact` mode.
4. **Prompt 4 — Expanded Widget Panel & Multi-Display:**
   - Full `expanded` widget grid, interactive Settings window, and `active` / `all` display modes.
5. **Prompt 5 — Packaging, Signing & Release Polish:**
   - Installer/DMG polish, macOS notarization & Windows signing workflows, performance profiling, and v1.0 release checklist.

---

## 4. macOS vs Windows Platform API Table

| Capability | macOS (`src-tauri/src/platform/macos.rs`, `objc2` family) | Windows (`src-tauri/src/platform/windows.rs`, `windows` crate) |
| --- | --- | --- |
| **Hide from Dock / Switcher** | `NSApplication::setActivationPolicy(Accessory)` + `NSWindowCollectionBehavior::IgnoresCycle` | `WS_EX_TOOLWINDOW` (and strip `WS_EX_APPWINDOW`) |
| **No Focus Stealing** | Non-activating panel behavior (`NSPanel` / `NonactivatingPanel` + `canBecomeKeyWindow = false`, `canBecomeMainWindow = false`) | `WS_EX_NOACTIVATE` + `SetWindowPos(..., SWP_NOACTIVATE)` |
| **Always On Top / Fullscreen** | `NSWindowLevel` above menu bar (`NSMainMenuWindowLevel + 3`) + `NSWindowCollectionBehavior::CanJoinAllSpaces \| FullScreenAuxiliary \| Stationary` | `HWND_TOPMOST` via `SetWindowPos` (re-asserted on style/display changes) |
| **Transparency & Glass** | `setOpaque(false)`, `setBackgroundColor(clearColor)`, `setHasShadow(false)`; native glass on macOS 26+ (Prompt 2) | WebView2 transparent window + `WS_EX_LAYERED` |
| **Display & Notch Geometry** | `NSScreen::screens()`, `backingScaleFactor`, `safeAreaInsets.top`, `auxiliaryTopLeftArea`, `auxiliaryTopRightArea`, Cocoa-to-top-left Y-flip | `EnumDisplayMonitors`, `GetMonitorInfoW` (`MONITORINFOF_PRIMARY`), `GetDpiForMonitor` (`MDT_EFFECTIVE_DPI`) |
| **Topology & Sleep/Wake Events** | `NSApplicationDidChangeScreenParametersNotification`, `NSWorkspaceDidWakeNotification` | Dedicated `HWND_MESSAGE` window listening for `WM_DISPLAYCHANGE`, `WM_DPICHANGED`, `WM_POWERBROADCAST` |
| **Selective Click-Through Wake** | `NSEvent::addGlobalMonitorForEventsMatchingMask` (`MouseMoved \| Dragged`) wakes `<= 60 Hz` poller only inside `720x320` window bounds | Lightweight coarse boundary-entry check wakes `<= 60 Hz` poller only inside `720x320` window bounds; re-apply `WS_EX_TOOLWINDOW \| WS_EX_NOACTIVATE` after every `set_ignore_cursor_events` toggle |
| **Tray & Autostart** | Tauri `tray-icon` (`NSStatusBar`) + `tauri-plugin-autostart` | Tauri `tray-icon` (Notification Area) + `tauri-plugin-autostart` |

---

## 5. Non-Goals

- **No commercial IP reuse:** Never imitate or copy commercial Dynamic Island apps' code, assets, icons, names, copy, or exact layouts.
- **No focus stealing:** Interacting with the island must not pull focus away from the user's active fullscreen video, game, or editor unless explicitly requested by a future interactive input field.
- **No dynamic native window resizing/hiding:** Never resize or hide the OS window to represent collapsed states.
- **No continuous high-frequency polling outside bounds:** Never poll cursor coordinates at 60 Hz while the cursor is outside the island's `720x320` bounds.
- **No Linux or mobile support in v1:** Targets are strictly macOS 14+ and Windows 11 (Windows 10 best-effort).
