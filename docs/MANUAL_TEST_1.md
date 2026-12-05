# Manual Verification Checklist — Prompt 1

Run this checklist on a **real Mac** (ideally a notched MacBook Pro/Air plus an external monitor) and a **real Windows 11 PC** (Windows 10 best-effort). Automated tests and the browser agent cannot verify native window levels, Space behavior, focus policy, or hardware notch alignment.

---

## A. macOS Checklist (macOS 14+)

### 1. Launch, Dock & Switcher Visibility
- [ ] Run `pnpm tauri dev` (or launch the built `.app` from `pnpm tauri build`).
- [ ] Verify **no BNotch icon appears in the Dock**.
- [ ] Press `Cmd+Tab` and verify **BNotch does not appear in the app switcher**.
- [ ] Verify the BNotch tray icon appears in the macOS menu bar.

### 2. Positioning & Hardware Notch
- [ ] **On a notched MacBook (built-in display as primary):**
  - Verify the black pill docks cleanly centered over the hardware camera notch without clipping or vertical offset.
  - In dev mode (`pnpm tauri dev`), verify the debug overlay shows `notch:` matching the hardware notch width and `safeAreaInsets.top` height.
- [ ] **On a non-notched Mac / external display as primary:**
  - Verify a simulated top-center pill (`~164x34`) renders cleanly at top-center.

### 3. Non-Activating & Selective Click-Through
- [ ] Focus another app (e.g., Terminal, Safari, or Notes).
- [ ] Move the mouse onto the BNotch pill: verify it springs open into a rounded rectangle.
- [ ] Click on the expanded pill and verify **the previously active app keeps focus** (menu bar title does not switch to BNotch).
- [ ] Move the mouse just outside the pill (inside the invisible `720x320` window area, e.g. to the left/right of the pill over menu bar items or desktop windows) and click: verify **clicks pass straight through** to the menu bar or underlying window.
- [ ] Open Activity Monitor and leave the cursor outside the `720x320` window bounds for 15 seconds: verify BNotch idle CPU stays **< 1%** and RAM stays **< 80 MB**.

### 4. Spaces, Fullscreen, Sleep/Wake & Display Changes
- [ ] Switch macOS Spaces (`Ctrl+Left/Right`): verify BNotch remains visible on every Space.
- [ ] Put another app into native macOS Fullscreen (e.g., Safari or QuickTime): verify BNotch remains visible above the fullscreen app.
- [ ] Sleep the Mac (`Apple Menu -> Sleep`), wait 10 seconds, and wake it: verify BNotch remains positioned correctly and click-through still works.
- [ ] Change display resolution / scaling in System Settings -> Displays: verify BNotch repositions to the new top-center / notch center.
- [ ] Plug in and unplug an external monitor (switching primary display if applicable): verify BNotch survives without crashing and repositions cleanly.

### 5. Tray Menu & Persistence
- [ ] Click `Hide BNotch` in the menu bar tray: verify the pill disappears cleanly and clicks over the notch area pass through (window is transparent & click-through, not destroyed).
- [ ] Click `Show BNotch`: verify the pill returns.
- [ ] Click `Settings...`: verify the stub subtitle updates when hovering the pill.
- [ ] Toggle `Launch at login`, reopen tray menu, and verify the checkmark persists (and toggle back off when done testing).
- [ ] Click `Quit BNotch`: verify the process exits cleanly.

---

## B. Windows Checklist (Windows 11 / Windows 10 best-effort)

### 1. Launch, Taskbar & Alt-Tab Visibility
- [ ] Run `pnpm tauri dev` (or launch the built binary from `pnpm tauri build`).
- [ ] Verify **no BNotch icon appears on the Windows Taskbar**.
- [ ] Press `Alt+Tab` and verify **BNotch does not appear in the task switcher**.
- [ ] Verify the BNotch icon appears in the Windows system tray (Notification Area).

### 2. Positioning & DPI Scaling
- [ ] On a 100% (96 DPI) primary monitor: verify the pill is centered at top-center of the primary display.
- [ ] Change Windows display scale to `125%`, `150%`, or `200%`: verify BNotch repositions immediately without clipping or drifting off-center.

### 3. Non-Activating & Selective Click-Through (Extended Style Preservation)
- [ ] Focus another app (e.g., Explorer, Notepad, or a maximized browser).
- [ ] Hover the BNotch pill: verify it springs open into a rounded rectangle.
- [ ] Click the expanded pill and verify **the foreground app does not lose focus** (`WS_EX_NOACTIVATE` active).
- [ ] Move the mouse outside the pill (within the top-center `720x320` region, e.g. browser tabs behind it) and click: verify **clicks pass through** to the browser tab.
- [ ] Hover the pill again, then move off it multiple times (forcing multiple `set_ignore_cursor_events` toggles), and verify **BNotch still never appears in Taskbar/Alt-Tab and still never steals focus** (verifies `WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE` re-application).
- [ ] Check Task Manager with cursor outside the `720x320` bounds: verify idle CPU **< 1%** and RAM **< 80 MB**.

### 4. Fullscreen, Sleep/Wake & Monitor Unplug
- [ ] Maximize / fullscreen a browser or borderless window: verify BNotch stays topmost (`HWND_TOPMOST`) above it.
- [ ] Put PC to Sleep and wake it: verify BNotch repositions and remains topmost and click-through.
- [ ] Unplug / re-plug a secondary monitor or change resolution: verify BNotch stays on the primary display at top-center.

### 5. Tray Menu
- [ ] Test `Hide BNotch` / `Show BNotch`, `Settings...`, `Launch at login`, and `Quit BNotch`.
