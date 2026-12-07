# Draft Release Notes — BNotch `v0.1.0`

Welcome to **BNotch `v0.1.0`** (**Developed by "BELLI"**), the first public release of a free, open-source, local-only Dynamic Island utility for macOS and Windows.

## Highlights

- **Physics-Driven Dynamic Island & Multi-Tier Liquid Glass:** Smooth Motion spring morphs across `idle`, `peek`, `compact`, and `expanded` states inside a fixed `720x320` click-through overlay, featuring native macOS `NSGlassEffectView` (`Tier A` on macOS 26+), Windows 11 DWM Acrylic + SVG refraction (`Tier B`), and accessible high-contrast fallbacks (`Tier C`).
- **Media & Calendar Activities:** Now Playing integration (`ungive/mediaremote-adapter` `v0.8.0` BSD-3-Clause + AppleScript fallback on macOS; GSMTC on Windows) with artwork palette extraction, three visualizer styles (`bars`, `waves`, `pulse`), and upcoming Calendar alerts (`EventKit` on macOS + validated `.ics` feeds on Windows/macOS).
- **Files Tray & Top-Edge Drop Pipelines:** Drop files onto the island to keep persistent path references or opt into sandboxed tray copies, drag files cleanly back out to external apps, and automate tasks using 3 built-in safe, non-shell Pipelines (ZIP compress, date rename, staged copy).
- **Quick Widgets & Separate Settings Window:** Includes `Notes` (autosave), `To-dos`, `Timer / Stopwatch / Pomodoro`, `Battery`, opt-in `Webcam Mirror`, customizable global shortcut, multi-display targeting (`Primary` / `Active` / `All`), accessible VoiceOver/Narrator landmarks, local rotating logs, crash-safe `.bak` settings recovery, and offline **Copy Diagnostics**.

## Downloads & First-Launch Notes

- **macOS (`arm64` / `x64` `.dmg`):** Unsigned community builds trigger Gatekeeper. Right-click `BNotch.app` → **Open** (or use **System Settings → Privacy & Security → Open Anyway**).
- **Windows (`-setup.exe` NSIS & Portable `.zip`):** Unsigned builds trigger SmartScreen (`More info` → `Run anyway`).
- **Auto-Updates:** Verified via `tauri-plugin-updater` (`latest.json`) when signed by the maintainer keypair.

## Verification Status

All automated lint, typecheck, Vitest + `axe-core`, bundle budget (`<= 300 KB` gzip), Clippy, Rust unit tests, and macOS clean-clone app bundle checks pass. Physical notched Mac, external monitor, and Windows 11 hardware benchmarks are tracked in `docs/PERF.md` and `docs/HANDOFF_5.md` (`needs human verification`).
