# Full Repository Audit — BNotch v0.1.0-rc.1 (`AUDIT.md`)

A comprehensive security, reliability, dead-code, performance, and UX/accessibility audit conducted across `src-tauri/`, `src/`, `scripts/`, `capabilities/`, and `.github/workflows/`.

---

## Severity Ranking Summary

| ID | Severity | Area | Finding | Resolution |
|---|---|---|---|---|
| `AUD-01` | **P0** | Security / CSP | `"csp": null` in [src-tauri/tauri.conf.json](../src-tauri/tauri.conf.json) disables Content Security Policy in production WebViews. | Fixed in Prompt 5: strict CSP blocking inline scripts, remote connections, `<object>`, and framing. |
| `AUD-02` | **P0** | Security / Path Traversal | `sanitize_raw_path` ([files_tray.rs](../src-tauri/src/files_tray.rs)) rejected `..` and NUL bytes but permitted relative paths; `save_tray_files` persisted client items without re-validation. | Fixed in Prompt 5: enforce `path.is_absolute()` + strict array/path validation in IPC commands. |
| `AUD-03` | **P0** | Security / Pipelines | `validate_app_target` ([pipelines.rs](../src-tauri/src/pipelines.rs)) did not block Windows/macOS shell script extensions (`.bat`, `.cmd`, `.ps1`, `.vbs`, `.sh`), and `execute_pipeline` lacked input/step caps. | Fixed in Prompt 5: deny script extensions & bound step/input arrays. |
| `AUD-04` | **P1** | Security / Least Privilege | Single coarse [default.json](../src-tauri/capabilities/default.json) granted `store:default`, `dialog:default`, and `autostart` across `island`, secondary `island-display-*`, and `settings` windows. | Fixed in Prompt 5: split into least-privilege `island.json`, `settings.json`, and read/event-only `multi-display.json`. |
| `AUD-05` | **P1** | Security / SSRF & IPC Bounds | [ics.rs](../src-tauri/src/ics.rs) allowed loopback/link-local/metadata URLs (`127.0.0.1`, `localhost`, `169.254.169.254`) and unbounded text reads; `save_v2_settings` had no size cap. | Fixed in Prompt 5: reject local/private hosts, cap ICS response (`2 MB`), cap settings payload (`512 KB`). |
| `AUD-06` | **P1** | Reliability / Storage | `settings.rs` persisted via plain `store.save()` without write-temp/fsync/rename atomicity or `.bak` fallback recovery on crash. | Fixed in Prompt 5: atomic write-temp + `sync_all` + rename + `.bak` recovery. |
| `AUD-07` | **P1** | Reliability / Lifecycle | Multiple app launches spawned competing tray icons and overlay windows; no rolling log file or offline diagnostics export existed. | Fixed in Prompt 5: `tauri-plugin-single-instance`, rotating local logs (`512 KB x 3`), and zero-network **Copy diagnostics**. |
| `AUD-08` | **P1** | Performance / Build | Vite emitted `> 500 kB` chunk warning (`index-*.js` = `538.87 kB` raw) and lacked automated CI bundle-budget enforcement. | Fixed in Prompt 5: split React/Motion/i18next vendor chunks cleanly + added `check-bundle-budget.mjs` (`< 300 KB` gzip gate). |
| `AUD-09` | **P2** | Dead Code | [src/lib/hitRect.ts](../src/lib/hitRect.ts) (`toLogicalHitRect`, `rectsEqual`) was orphaned after Prompt 2 switched to `MotionValue` `flushGeometryToRust`. | Removed in Prompt 5 cleanup. |
| `AUD-10` | **P2** | Accessibility / Contrast | Bright white desktop wallpapers can lower legibility of frosted white text; VoiceOver lacked polite announcement on track/event changes. | Fixed in Prompt 5: adaptive scrim on bright wallpapers + `aria-live="polite"` status announcer. |
| `AUD-11` | **P2** | Audio / Media UX | Visualizer animates from play state rather than live desktop audio spectrum FFT. | Documented as GitHub issue draft [001-real-audio-spectrum-visualizer.md](issues/001-real-audio-spectrum-visualizer.md). |
| `AUD-12` | **P2** | Calendar Integration | Google/Microsoft OAuth calendars require third-party cloud app credentials beyond EventKit & local ICS. | Documented as GitHub issue draft [002-calendar-oauth-google-outlook.md](issues/002-calendar-oauth-google-outlook.md). |
| `AUD-13` | **P2** | macOS HUD | `MacosHudProvider` currently exposes an Accessibility-gated stub awaiting global media-key `CGEventTap` interception. | Documented as GitHub issue draft [003-macos-volume-brightness-hud-capture.md](issues/003-macos-volume-brightness-hud-capture.md). |
| `AUD-14` | **P2** | Windows Glass | `SetWindowRgn` + `Effect::Acrylic` needs real Windows 11 verification across build numbers vs DirectComposition clip. | Documented as GitHub issue draft [004-windows-11-acrylic-setwindowrgn-dcomp.md](issues/004-windows-11-acrylic-setwindowrgn-dcomp.md). |
| `AUD-15` | **P3** | Localization | `i18next` ships with English (`en`) only. | Documented as GitHub issue draft [005-multi-language-i18n-translations.md](issues/005-multi-language-i18n-translations.md). |
| `AUD-16` | **P3** | Files Tray Thumbnails | Non-image previews use OS file-type icons; PDF/video rich thumbnails via QuickLook/Shell `IShellItemImageFactory` are deferred. | Documented as GitHub issue draft [006-dnd-rich-quicklook-video-thumbnails.md](issues/006-dnd-rich-quicklook-video-thumbnails.md). |

---

## 2. Detailed Security Review Verification

### Tauri Capabilities Least-Privilege Matrix
After Prompt 5 remediation:
- **`island` window ([src-tauri/capabilities/island.json](../src-tauri/capabilities/island.json)):** Core window/event APIs (`core:default`), scoped `store:allow-load`/`get-store`/`get`/`set`/`save`/`reload`, `dialog:allow-open` (Files Tray browse), and read-only `autostart:allow-is-enabled` (for first-run migration). No `autostart` write or destructive store delete calls.
- **`settings` window ([src-tauri/capabilities/settings.json](../src-tauri/capabilities/settings.json)):** Core APIs (`core:default`), scoped store read/write permissions, `dialog:allow-open`/`allow-save`/`allow-message`, `autostart` read/write, and `updater:allow-check`/`download`/`install`/`download-and-install`.
- **`island-display-*` windows ([src-tauri/capabilities/multi-display.json](../src-tauri/capabilities/multi-display.json)):** Strict read-only `core:default`, `store:allow-load`/`get-store`/`get`/`reload`, and `autostart:allow-is-enabled`. Zero filesystem/dialog/store-write/updater permissions.

### Strict Content Security Policy (CSP)
Replaced `"csp": null` in [src-tauri/tauri.conf.json](../src-tauri/tauri.conf.json) with:
```text
default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; media-src 'self' mediastream:; object-src 'none'; base-uri 'self'; form-action 'none'; frame-ancestors 'none'
```
- **Why `'unsafe-inline'` only in `style-src`:** Required by React runtime inline style objects (`style={{ ... }}`) and CSS custom property bindings (`--media-dominant`), while `script-src 'self'` strictly blocks all inline/eval scripts.

### Every IPC Command Input Audit
| Command | Validation Enforced |
|---|---|
| `set_hit_rect`, `set_glass_region`, `set_display_mode` | Strongly typed Rust structs/enums (`LogicalRect`, `GlassRegionConfig`, `DisplayMode`). |
| `save_v2_settings` | Payload serialized byte length `<= 512 KB`, JSON object/null check, clamped ranges in TS + Rust. |
| `add_calendar_ics_url` | Strict `http://`/`https://` scheme via URL parser, length `<= 2048`, loopback/link-local/private metadata IP rejection, `2 MB` body cap, `5 s` timeout. |
| `ingest_dropped_paths` | `sanitize_raw_path` requires non-empty, zero `\0`, no `..`, and `is_absolute()`; batch cap `<= 200`; `200 MB` file copy guard & directory reference-only guard. |
| `save_tray_files` | Re-validates every item's `path` and `original_path` with `sanitize_raw_path`; item count cap `<= 250`. |
| `execute_pipeline` | Batch input cap `<= 100`, step count cap `<= 12`, `sanitize_filename_component` (`/` `\` `..` `:` `\0` stripped/rejected), zero shell execution, script file targets (`.bat`/`.cmd`/`.ps1`/`.vbs`/`.sh`) rejected. |
| `set_global_shortcut` | Trimmed non-empty string `<= 64` chars without control bytes before `global_shortcut().register(...)`. |
| `open_permission_settings` | Closed enum `PermissionKind` mapped exclusively to compile-time static URIs (`x-apple.systempreferences:...` / `ms-settings:...`). |
