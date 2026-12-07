# Changelog

All notable changes to BNotch (**Developed by "BELLI"**) are documented in this file.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.1.0-rc.1] - 2026-12-06

### Added
- **Shell & Positioning (`src-tauri/`):** Fixed `720x320` transparent always-on-top island overlay anchored across macOS notched displays, external monitors, and Windows screens (`Primary`, `Active`, and `All` display modes) with a 60 Hz click-through poller active only while the cursor is inside island bounds.
- **Island Engine & Liquid Glass UI (`src/engine/`, `src/glass/`):** Pure TypeScript state machine (`idle`, `compact`, `peek`, `expanded`), Motion spring morphing via CSS `clip-path` & `transform`, vertical/horizontal trackpad & pointer gestures, plugin API for Activities & Widgets, 6-layer liquid glass system (`Tier A` native macOS `NSGlassEffectView` / `Tier B` Windows Acrylic + SVG refraction / `Tier C` accessible solid fallback), and `/glass-lab`.
- **Platform Providers (`src-tauri/src/platform/`):** Strict trait isolation across macOS, Windows, and cross-platform Mock implementations covering Media (`mediaremote-adapter` v0.8.0 BSD-3-Clause + AppleScript fallback + Windows GSMTC + Rust artwork color palette extraction), Calendar (macOS `EventKit` + RFC 5545 `.ics` feeds on Windows/macOS), Power/Battery, System/Display/Fullscreen state, and stub Notifications/HUD.
- **Product Features & Settings Window:** Media visualizers (`bars`, `waves`, `pulse`) & scrolling marquee, Calendar widget & compact reminder activity, Files Tray (references or opt-in copy, native drag-out, offline volume/missing file handling), Top-Edge Drop Area with 3 built-in safe non-shell Pipelines, Quick Widgets (`Notes`, `To-dos`, `Timer/Stopwatch/Pomodoro`, `Battery`, opt-in `Mirror`), separate 7-tab accessible `Settings` window (`i18next`), and configurable global toggle shortcut.
- **Hardening, Packaging & Release:** Single-instance lock (`tauri-plugin-single-instance`), signed update checks (`tauri-plugin-updater`), atomic settings writes + `.bak` recovery, rolling local log rotation, local redacted **Copy Diagnostics**, split least-privilege Tauri capabilities, strict CSP, SSRF & script-extension validation, bundle gzip budget gate (`<= 300 KB`), high-contrast glass scrims & `aria-live` announcements, and multi-arch CI/Release workflows (macOS `arm64`/`x64` `.dmg`, Windows NSIS `.exe` + portable `.zip`).
