# BNotch Architecture

**Developed by "BELLI"**

## High-Level System Diagram

```mermaid
flowchart LR
  subgraph Frontend["Frontend WebView (React 19 + Zustand + Motion)"]
    Engine["State Machine & Plugin Registry<br/>src/engine/"]
    Glass["Liquid Glass 6-Layer Shell<br/>src/glass/ & IslandContainer"]
    Widgets["Activities & Quick Widgets<br/>Media / Calendar / Files / Pipelines / Notes / Mirror"]
    SettingsUI["Settings Window (?window=settings)<br/>SettingsApp.tsx + i18next"]
  end

  subgraph Core["Rust Core (OS-Agnostic)"]
    IPC["Tauri IPC Commands & Capabilities<br/>island / multi-display / settings"]
    HitTest["60 Hz Selective Hit-Test Poller<br/>hit_test.rs & positioning.rs"]
    Providers["Provider Manager<br/>providers/mod.rs & ics.rs & artwork.rs"]
    FileOps["Safe Files Tray & Pipelines<br/>files_tray.rs & pipelines.rs"]
    Storage["Atomic JSON Store + Logger<br/>settings.rs & logger.rs"]
  end

  subgraph OS["Strict Platform Boundary (src-tauri/src/platform/)"]
    Mac["macOS (objc2)<br/>NSGlassEffectView, EventKit, IOKit,<br/>MediaRemoteAdapter + AppleScript"]
    Win["Windows (windows crate)<br/>DWM Acrylic, GSMTC Media,<br/>Win32 Power & Workspace"]
    Mock["Cross-Platform Mock<br/>Unit Tests & Browser Agent"]
  end

  Glass -->|"rAF throttled set_hit_rect + set_glass_region"| IPC
  Widgets --> IPC
  SettingsUI --> IPC
  IPC --> HitTest
  IPC --> Providers
  IPC --> FileOps
  IPC --> Storage
  HitTest --> OS
  Providers --> OS
  FileOps --> OS
```

## Core Architectural Invariants

1. **Strict OS Isolation (`AGENTS.md` §1):** All `objc2`, AppKit, EventKit, CoreFoundation, and Win32/WinRT calls live exclusively in `src-tauri/src/platform/{mod,macos,windows}.rs`. Core modules (`lib.rs`, `positioning.rs`, `hit_test.rs`, `settings.rs`, `tray.rs`, `files_tray.rs`, `pipelines.rs`, `ics.rs`, `logger.rs`) operate purely on OS-agnostic types (`LogicalPoint`, `LogicalSize`, `LogicalRect`, `DisplayInfo`, `IslandLayout`) and traits (`PlatformBackend`, `MediaProvider`, `CalendarProvider`, `PowerProvider`, `NotificationProvider`, `SystemProvider`, `HudProvider`).
2. **Fixed Overlay Geometry & Selective Click-Through:** The native island window maintains a fixed `720x320` logical footprint. Collapsing never hides or resizes the OS window; instead, idle/collapsed states enable click-through (`ignore_cursor_events = true`) outside `hit_test`'s tracked interactive bounds, with the `60 Hz` poller sleeping whenever the cursor leaves the `720x320` frame.
3. **Least-Privilege Window Capabilities:** Per-window Tauri capabilities separate `island`, `island-display-*` (read-only mirrors), and `settings` (updater checks, autostart writes, save/export dialogs), paired with a strict local-only WebView CSP (`default-src 'self'`).
4. **Local-Only Reliability:** All configuration saves go through atomic `.tmp` + `sync_all` + `.bak` recovery writes (`settings.rs`), logs rotate cleanly at `512 KB` × 3 archives (`logger.rs`), pipelines execute typed non-shell file operations with path validation, and **Copy Diagnostics** runs locally without transmitting anything over the network.
