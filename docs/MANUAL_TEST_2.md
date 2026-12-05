# Manual Verification Checklist — Prompt 2 (Engine, Motion & Liquid Glass)

Run this checklist on a **real macOS 26+ Mac** (plus macOS 14–25 if available) and a **real Windows 11 PC**. Automated Vitest/Cargo checks cannot verify native `NSGlassEffectView` compositing, Windows DWM Acrylic clipping, or OS accessibility notifications.

---

## A. macOS 26+ (Tier A Native Glass)

### 1. Idle Pure-Black Notch Merge
- [ ] Launch `pnpm tauri dev`.
- [ ] In `idle` state on a notched MacBook, verify the pill is **pure `#000000` black** with zero frosted halo or `NSGlassEffectView` blur bleeding around the hardware notch.
- [ ] Confirm the dev HUD reports `state: idle · tier: A (native)`.

### 2. Hover Peek, Morph & Specular Rim
- [ ] Move pointer over the notch/pill: verify it morphs smoothly (`idle` -> `peek`) using spring physics and reveals native `NSGlassEffectView` behind the webview.
- [ ] Move the pointer slowly across the peeking and expanded island: verify the **specular rim highlight follows the cursor smoothly** along the rounded corners.
- [ ] Move pointer off the `peek` island: verify it returns to pure black `idle` (no lingering glass frame).

### 3. Gestures, Expanded Widgets & Typing Lock
- [ ] Click or two-finger swipe down while hovering: verify it morphs into `expanded` showing the **Clock** (2-cell) and **Demo Timer** (4-cell) widgets.
- [ ] Start the **Demo Timer** (`1m` or `Start`) and swipe up (or click `Close`): verify the island collapses to **`compact("demo-timer")`** showing leading `"Timer"` indicator + trailing live countdown.
- [ ] While in `compact("demo-timer")`, swipe up to dismiss it; wait `15 s` (`autoReturnDismissed = true`) and verify it auto-returns.
- [ ] Open `expanded`, click into the Timer label `<input>`, type text, and leave the mouse away for `> 10 s`: verify **`Typing Lock` keeps the island open** and neither `leave` nor the `10 s` inactivity timeout closes it. Blur the input and verify it closes `10 s` later.
- [ ] Click `Configure` -> toggle **Always open on hover**, **Invert vertical**, and reorder/disable Clock or Timer -> quit and relaunch -> verify registry order/settings persist.

### 4. macOS Accessibility Toggles (Live Updates)
- [ ] Open `System Settings > Accessibility > Display`:
  - Toggle **Reduce transparency** ON -> verify `tier` drops to `C` (`[RT]`), `NSGlassEffectView` hides immediately, and the surface becomes solid opaque.
  - Toggle **Increase contrast** ON -> verify `[IC]` activates and borders/rim become crisp high-contrast.
  - Toggle **Reduce motion** ON -> verify `[RM]` activates and morphs switch to simple fades without spring overshoot or content blur.

---

## B. Windows 11 (Tier B DWM Acrylic + SVG Refraction)

### 1. Capabilities & Native Glass Clipping
- [ ] Run `pnpm tauri dev` on Windows 11 (`build >= 22000`).
- [ ] Confirm dev HUD reports `state: idle · tier: B (native)` and the idle pill is **pure black** with zero Acrylic rectangle around it.
- [ ] Hover (`peek`) and click (`expanded`):
  - Verify DWM Acrylic blurs the desktop behind the island **strictly inside the rounded pill/panel shape** (no `720x320` rectangular blur box bleeding outside the island!).
  - Verify SVG `feDisplacementMap` refraction is visible over high-contrast desktop text/icons without severe frame drops.
  - **Important check:** Toggle hover/click several times and verify `WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE` remains intact (still hidden from Taskbar/Alt-Tab and still never steals focus!).
  - *(Note any DWM `SetWindowRgn` vs `Effect::Acrylic` visual issues directly in `HANDOFF_2.md` for refinement.)*

### 2. Windows Accessibility Toggles
- [ ] Toggle `Settings > Personalization > Colors > Transparency effects` OFF -> verify BNotch switches immediately to Tier C solid fallback.
- [ ] Toggle Windows Contrast Theme / High Contrast ON -> verify `[IC]` high-contrast rim activates.
- [ ] Toggle Windows Animation effects OFF -> verify `[RM]` simple-fade mode activates.

---

## C. Dev `/glass-lab` Visual Check (Chrome / Edge)

- [ ] Run `pnpm dev` and open `http://localhost:5173/glass-lab`.
- [ ] Drag every material slider (Blur, Saturation, Tint Opacity, Specular Intensity/Radius, Rim Opacity/Width, Refraction Strength, Radii, Morph Stiffness/Damping) and switch Dark/Light themes over all 4 wallpapers.
- [ ] Test the **Gesture Test Harness** buttons (`Wheel Down`, `Wheel Up`, `Wheel Next`, `Swipe Up/Down/Left/Right`) and inversion checkboxes.
