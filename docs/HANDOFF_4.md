# Prompt 4 Handoff — BNotch

**Milestone:** Prompt 4 of 5 (Media Visualizer & Marquee, Calendar Filters, Files Tray + Drag-Out, Top-Edge Drop Area & Safe Pipelines, Quick Widgets, Separate Accessible Settings Window, Multi-Display `active`/`all`, Global Shortcut, Keyboard Nav, `i18next` EN Scaffold)

---

## 1. What Exists

### Rust / Tauri v2 Backend (`src-tauri/`)
- [src-tauri/Cargo.toml](src-tauri/Cargo.toml) & [src-tauri/capabilities/default.json](src-tauri/capabilities/default.json): Added approved crates (`tauri-plugin-global-shortcut`, `tauri-plugin-dialog`, pure-Rust `zip` with `deflate`) and OS drag/icon features on `objc2-app-kit` and `windows`, plus capability scope across `"island"`, `"island-display-*"`, and `"settings"`.
- [src-tauri/src/files_tray.rs](src-tauri/src/files_tray.rs): O(1) `symlink_metadata` file reference ingestion by default plus opt-in `"copy_into_tray"` mode, local PNG/JPEG thumbnail extraction (`48x48`) with folder/huge-file safeguards, network volume flags, and missing/offline refresh status + unit tests.
- [src-tauri/src/pipelines.rs](src-tauri/src/pipelines.rs): Typed safe pipelines (`CopyToFolder`, `ZipArchive`, `RenamePattern`, `OpenWithApp`), 3 built-in pipelines (`builtin-zip`, `builtin-date-rename`, `builtin-copy-zip`), strict path/filename/traversal/shell-character sanitization, ZERO arbitrary shell invocation, plus unit tests.
- [src-tauri/src/platform/mod.rs](src-tauri/src/platform/mod.rs), [macos.rs](src-tauri/src/platform/macos.rs), [windows.rs](src-tauri/src/platform/windows.rs): Extended `PlatformBackend` cleanly behind strict OS isolation with `set_keyboard_focus_allowed` (keeps hover non-activating, permits key input on typingLock/shortcut), `is_external_drag_near_top`, `is_network_volume`, `file_thumbnail_or_icon_data_url`, `start_native_file_drag` (`NSDraggingSession` on macOS, `CIDLData_CreateFromIDArray` + `SHDoDragDrop` on Windows), `reveal_in_file_manager`, and `open_with_app`.
- [src-tauri/src/positioning.rs](src-tauri/src/positioning.rs) & [src-tauri/src/hit_test.rs](src-tauri/src/hit_test.rs): Implemented `DisplayMode::Active` cursor/screen routing and `compute_all_island_layouts` (`DisplayMode::All` multi-display window spawning in `lib.rs`), plus top-edge drag wake (`evaluate_should_ignore_with_drag`, `"island://external-drag"`).
- [src-tauri/src/settings.rs](src-tauri/src/settings.rs), [providers/mod.rs](src-tauri/src/providers/mod.rs), [tray.rs](src-tauri/src/tray.rs), [lib.rs](src-tauri/src/lib.rs): Versioned `settings_v2` storage, tray files & calendar range persistence, `"settings"` separate Tauri window builder, global shortcut handler, and 15 new Tauri commands; types exported via `ts-rs` into [src/types/generated.ts](src/types/generated.ts).

### Frontend Features, Quick Widgets, Settings Window & Localization (`src/`)
- **Media:** [src/components/MediaActivity.tsx](src/components/MediaActivity.tsx) & [src/components/MediaVisualizer.tsx](src/components/MediaVisualizer.tsx) — compact artwork + CSS visualizer (`bars`, `waves`, `pulse`), `artwork` vs `white` tinting, album corner radius, song-change flash, overflow text marquee (disabled under Reduce Motion), and original SVG source-app icons.
- **Calendar:** [src/providers/calendarFilter.ts](src/providers/calendarFilter.ts) & [src/components/CalendarActivity.tsx](src/components/CalendarActivity.tsx) — calendar filter pills, `daysBehind`/`daysAhead`, `showAllDayEvents` & `showMultiDayEvents` toggles, and compact `"in Nm"` indicator.
- **Files Tray & Drop Area:** [src/store/filesStore.ts](src/store/filesStore.ts), [src/engine/pipelines.ts](src/engine/pipelines.ts), [src/components/FilesTrayWidget.tsx](src/components/FilesTrayWidget.tsx), [src/components/DropAreaOverlay.tsx](src/components/DropAreaOverlay.tsx) — reference vs copy drop, multi-select, drag-out, missing/network indicators, persistence, top-edge drop targets, and direct Tauri `onDragDropEvent` target routing.
- **Lazy-Loaded Quick Widgets (`src/components/widgets/`):**
  - [NotesWidget.tsx](src/components/widgets/NotesWidget.tsx) + [notesTodosStore.ts](src/store/notesTodosStore.ts) (Plain/Markdown toggle + safe preview + debounced autosave + `typingLock`)
  - [TodosWidget.tsx](src/components/widgets/TodosWidget.tsx) (Add/check/delete CRUD + persistence)
  - [TimerSuiteWidget.tsx](src/components/widgets/TimerSuiteWidget.tsx) + [timerSuiteStore.ts](src/store/timerSuiteStore.ts) (Timer presets, Stopwatch w/ laps, Pomodoro 25m/5m/15m cycles + live compact activity)
  - [BatteryWidget.tsx](src/components/widgets/BatteryWidget.tsx) & [MirrorWidget.tsx](src/components/widgets/MirrorWidget.tsx) (checks camera permission non-intrusively; invokes `getUserMedia` only on explicit click)
- **Settings Window, Versioning & i18next:** [src/store/settingsSchema.ts](src/store/settingsSchema.ts), [src/store/settingsStore.ts](src/store/settingsStore.ts), [src/windows/SettingsApp.tsx](src/windows/SettingsApp.tsx) (7 WAI-ARIA `tablist`/`tabpanel` tabs with live Activities & Glass previews, Pipeline Editor, JSON Import/Export/Reset, cross-window sync), [src/i18n/index.ts](src/i18n/index.ts) + [en.json](src/i18n/en.json).

---

## 2. Verification Status & Known Issues

### Passed Locally
- `pnpm lint` (`eslint .`) — **passed** (0 errors, 0 warnings)
- `pnpm typecheck` (`tsc --noEmit`) — **passed**
- `pnpm test` (`vitest run`) — **passed** (**11 test files, 39 tests**: includes `settingsSchema.test.ts` (4), `pipelines.test.ts` (3), `widgets.test.tsx` (6), `settingsAccessibility.test.tsx` (2 w/ `axe-core` audit = 0 violations))
- `pnpm build` (`vite build`) — **passed**, producing code-split lazy chunks:
  - `dist/index.html`: `0.45 kB` | gzip `0.29 kB`
  - `dist/assets/index-*.css`: `16.36 kB` | gzip `3.62 kB`
  - `dist/assets/index-*.js`: `538.87 kB` | gzip `166.56 kB`
  - Lazy chunks (`SettingsApp`, `FilesTrayWidget`, `NotesWidget`, `TodosWidget`, `MirrorWidget`, `BatteryWidget`, `notesTodosStore`): `0.46 kB`–`5.47 kB` gzip (`182.8 kB` gzip across all JS/CSS chunks combined, under the `300 KB` gzip budget)
- `cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings` — **passed** (0 warnings)
- `cargo test --manifest-path src-tauri/Cargo.toml` — **passed** (**30 unit tests passed** in `bnotch_lib`)

### `needs human verification`
1. **Browser agent visual inspection & `/docs/screens/` screenshots (`needs human verification`):** Chrome DevTools MCP failed to connect (`ENOENT` on `DevToolsActivePort` because Chrome remote debugging was not active). Widget rendering and `axe-core` compliance on `/settings` were verified in Vitest (`widgets.test.tsx`, `settingsAccessibility.test.tsx`), while live Chromium inspection, color-contrast painting checks, and `/docs/screens/` captures require manual verification via [docs/MANUAL_TEST_4.md](docs/MANUAL_TEST_4.md).
2. **Real OS Drag-In / Drag-Out, Global Shortcut, Webcam Hardware LED & Multi-Display Windows (`needs human verification`):** macOS (`NSDraggingSession`, `NSPasteboardNameDrag`, non-activating key focus toggle, `EventKit` calendar range) and Windows 11 (`SHDoDragDrop`, `GetAsyncKeyState` drag wake, WinRT/Shell compilation in `windows.rs`, `active`/`all` multi-monitor windows) need interactive testing on real macOS and Windows 11 hosts per [docs/MANUAL_TEST_4.md](docs/MANUAL_TEST_4.md).
3. **Idle CPU (`< 1%`) & Idle RAM (`< 80 MB`) Tauri runtime profiling (`needs human verification`):** Deferred to real Tauri desktop measurement alongside Prompt 5 release profiling.

---

## 3. Exact Verification Commands

```bash
./scripts/check-all.sh
```
