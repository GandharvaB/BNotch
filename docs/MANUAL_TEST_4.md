# Manual Verification Checklist — Prompt 4 (Features & Settings)

Run this checklist on a **real macOS machine** and a **real Windows 11 PC**. Automated CI/Vitest/Cargo suites verify store migrations, path sanitization, pipeline zip/rename logic, widget logic, and `axe-core` rules on the Settings DOM, whereas OS drag-and-drop, native drag-out, global shortcuts across focused apps, webcam prompts, and multi-monitor windows require hardware verification.

---

## A. Media, Calendar & Visual Polish

### 1. Media Visualizer, Effects & Marquee
- [ ] Play a long-titled track (> 25 characters) in **Music**, **Spotify**, or **Chrome**:
  - [ ] Verify the **compact** pill shows rounded artwork (`albumCornerRadiusPx`) on the left and the active **animated visualizer** on the right.
  - [ ] Switch visualizer style in Settings > Activities (**Bars**, **Waves**, **Pulse**) and toggle **Artwork Tint** vs **Pure White**; confirm compact, peek, and expanded cards update live.
  - [ ] Confirm **song-change flash** pulses briefly when changing tracks (and does not run when OS Reduce Motion is enabled).
  - [ ] Verify long track titles/artists smoothly marquee in Expanded view and pause cleanly under Reduce Motion.

### 2. Calendar Filters & Window
- [ ] Open Settings > Activities -> adjust **Days behind** (`0..7`), **Days ahead** (`1..30`), toggle **Show all-day events** / **Show multi-day events**, and toggle per-calendar filter pills in the Calendar widget.
- [ ] Verify upcoming urgent meetings render `"<Title> (in Nm)"` in the compact trailing slot.

---

## B. Files Tray & Top-Edge Drop Area (macOS & Windows)

### 1. Drag-In from Finder (macOS) / Explorer (Windows)
- [ ] With the island **collapsed (`idle`)**, drag a file from Finder/Explorer toward the top-center of the screen (`top 150px`):
  - [ ] Confirm the wider **Drop Area** wakes open automatically and accepts drops onto either **Add to Files Tray** or any enabled pipeline button (**Archive to ZIP**, **Date Prefix Rename**, **Stage Copy + ZIP**).
  - [ ] Drop a second file normally on the idle desktop edge without dragging (`pressedMouseButtons == 0` / mouse up) and verify the island does **not** trigger falsely or steal clicks.
- [ ] In **Files Tray**:
  - [ ] Confirm default drop stores **file references** (`Ref` badge) without duplicating disk bytes.
  - [ ] Enable **Copy into tray**, drop a local PNG/JPEG (< 4 MB), and confirm it copies into app data (`Copied` badge) with a square thumbnail preview.
  - [ ] Drop a **huge folder** (e.g., `node_modules` or build directory): verify it adds instantaneously as a folder reference without UI lag (and refuses `Copy into tray` with a helpful safeguard notice).
  - [ ] Mount or point to a **network volume** item (`SMB`/`NAS` or `\\server\share`): confirm `Network volume` badge appears, then disconnect volume / delete a referenced local file and click **Verify** -> confirm **Volume offline** / **Missing or moved** status renders gracefully.
  - [ ] Restart `BNotch` and confirm Files Tray items remain persisted.

### 2. Drag-Out & Multi-Select
- [ ] Select multiple items (`Cmd+Click` on macOS, `Ctrl+Click` on Windows, or checkboxes) in **Files Tray**.
- [ ] Drag a selected item (or click **Drag (N)** while pressing drag) out onto Desktop / Finder / Explorer / Mail compose:
  - [ ] **macOS:** Confirm `NSDraggingSession` accepts drop of all selected real files cleanly.
  - [ ] **Windows:** Confirm OLE `SHDoDragDrop` drops selected files cleanly into Explorer.
- [ ] Test **Remove Selected** and **Clear All**.

### 3. Safe Drop Pipelines
- [ ] Drop multiple files onto **Archive to ZIP** -> confirm a real `.zip` archive opens cleanly with valid sanitized entries.
- [ ] Drop a file onto **Date Prefix Rename** -> confirm `YYYY-MM-DD_<name>.<ext>` rename in place without shell execution.
- [ ] Open Settings > Files -> click **+ New Pipeline**, add a **Copy to folder** step using **Browse...** + **Rename pattern** + **ZIP archive**, and execute it cleanly from the Drop Area.

---

## C. Quick Widgets, Focus & Webcam Permission Flow

- [ ] **Notes:** Switch between **Markdown** (`Edit` / `Preview`) and **Plain Text**, verify typing locks the island open (`Typing Lock`), and reload after `> 400 ms` to confirm autosave persistence.
- [ ] **To-dos:** Add a task (`Enter`), toggle completion, and delete a task; confirm persistence across restarts.
- [ ] **Timer / Stopwatch / Pomodoro:** Test live compact countdowns in Timer (`5m`), count-up + laps in Stopwatch, and `25m Focus / 5m / 15m` cycles in Pomodoro (`ArrowLeft`/`ArrowRight` switches tabs).
- [ ] **Battery:** Confirm live percentage + AC/charging badge (`GetSystemPowerStatus` on Windows, `IOKit` on macOS).
- [ ] **Mirror (Camera Permission Gate):**
  - [ ] Before granting access, verify opening the island does **NOT** trigger an OS camera permission dialog and shows **Request Camera Access**.
  - [ ] Click **Request Camera Access** -> confirm OS camera prompt triggers only on click and renders mirrored video when granted.
  - [ ] Collapse the island (`Close` / `Esc`) -> verify the hardware webcam LED turns **off immediately**.

---

## D. Separate Settings Window, Multi-Display & Keyboard / Shortcut

- [ ] Open Settings from Tray (`Settings...`) or the Expanded bar (**Settings**):
  - [ ] Confirm a separate decorated native window opens cleanly (`BNotch Settings`), leaving the floating island responsive.
  - [ ] Visit all **7 tabs** (**General**, **Gestures**, **Activities**, **Widgets**, **Files**, **Glass**, **About**) using mouse and keyboard (`Tab`, `ArrowLeft`/`ArrowRight`, `Home`/`End`).
  - [ ] Confirm edits in Settings (e.g., Dark <-> Light Glass, Blur, Media visualizer style) update **both** the embedded Settings previews and the live floating island instantaneously.
  - [ ] Test **Export JSON**, edit one setting, then test **Import JSON** and **Reset All Settings**.
- [ ] **Multi-Display (`SPEC.md`):** Switch **Display Placement** between **Primary**, **Active** (follows cursor screen), and **All connected displays** (`island-display-*` secondary islands appear cleanly on external monitors).
- [ ] **Global Shortcut & Keyboard Nav:** Press `Cmd+Shift+B` (macOS) / `Ctrl+Shift+B` (Windows) from another app; verify the island opens, `Tab` moves cleanly through controls with clear `:focus-visible` outlines, and `Escape` collapses and returns focus without stealing focus during normal hover.

---

## E. Dev Browser Visual & Live Axe Checks (`needs human verification`)

- [ ] Start `pnpm dev` and open `http://localhost:5173/glass-lab` and `http://localhost:5173/settings` in Chrome/Edge with remote debugging enabled.
- [ ] Save visual screenshots (`prompt4-compact-media.png`, `prompt4-expanded-widgets.png`, `prompt4-drop-area.png`, `prompt4-settings.png`) into `/docs/screens/`.
- [ ] Run Chrome DevTools Lighthouse / axe accessibility scan on `/settings` (verifying color contrast & ARIA across all 7 tabs).
