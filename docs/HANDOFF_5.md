# Prompt 5 Handoff — BNotch (`v0.1.0-rc.1`)

**Developer:** Developed by "BELLI"

**Milestone:** Prompt 5 of 5 (Full Repo Audit, P0/P1 Hardening, Accessibility & Contrast, Reliability, Multi-Arch CI/CD + Signed Updater Workflows, Complete Documentation & Licensing, Clean-Clone Build Verification, Release Candidate Tagging)

---

## 1. What Was Built & Hardened

### Audit & Backlog (`AUD-01`–`AUD-16`)
- [`docs/AUDIT.md`](AUDIT.md): Full security, reliability, performance, and UX audit covering Tauri capability least-privilege separation, strict WebView CSP, full IPC command validation inventory, and Files Tray/pipeline path traversal protections. Fixed all `P0` and `P1` items immediately and moved `P2`/`P3` items to GitHub issue drafts under [`docs/issues/`](issues/001-real-audio-spectrum-visualizer.md) (`001` through `006`).
- Removed dead file `src/lib/hitRect.ts`.

### Security, Capabilities & Reliability (`src-tauri/`)
- **Strict CSP & Signed Updater Manifest Config (`tauri.conf.json`):** Enabled strict local CSP (`default-src 'self'`, `object-src 'none'`, `frame-ancestors 'none'`), `createUpdaterArtifacts: true`, and `plugins.updater` endpoint + project public key placeholder (`pubkey`; temporary keypair files deleted immediately, **zero private keys committed**).
- **Least-Privilege Capabilities (`src-tauri/capabilities/`):** Split monolithic `default.json` into [`island.json`](../src-tauri/capabilities/island.json), [`multi-display.json`](../src-tauri/capabilities/multi-display.json) (read-only mirrors), and [`settings.json`](../src-tauri/capabilities/settings.json) (`updater`, `autostart`, export/import dialogs restricted solely to Settings).
- **Single-Instance & Local Rotating Logs:** Registered `tauri-plugin-single-instance` first in [`src-tauri/src/lib.rs`](../src-tauri/src/lib.rs) (surfaces active island/settings on second launch) and `tauri-plugin-updater`. Added [`src-tauri/src/logger.rs`](../src-tauri/src/logger.rs) for local-only `512 KB` × 3 archive log rotation and `<HOME>` path redaction.
- **Crash-Safe Atomic Persistence:** Hardened [`src-tauri/src/settings.rs`](../src-tauri/src/settings.rs) with `.tmp` + `sync_all` + atomic rename + `.bak` fallback recovery (`atomic_write_json`, `load_json_with_backup`, `recover_settings_store_if_corrupt`), a `512 KB` cap on `settings_v2`, and unit tests simulating truncated main settings recovery.
- **IPC Input Hardening:**
  - [`files_tray.rs`](../src-tauri/src/files_tray.rs): Enforced `path.is_absolute()` inside `sanitize_raw_path` and added `validate_tray_items` (`MAX_TRAY_ITEMS = 250`).
  - [`pipelines.rs`](../src-tauri/src/pipelines.rs): Blocked script extensions (`.bat`, `.cmd`, `.ps1`, `.vbs`, `.js`, `.sh`, `.zsh`, `.bash`, `.command`, etc.) in `validate_app_target` and capped `MAX_PIPELINE_INPUTS = 100`, `MAX_PIPELINE_STEPS = 12`.
  - [`ics.rs`](../src-tauri/src/ics.rs) & [`providers/mod.rs`](../src-tauri/src/providers/mod.rs): Added `validate_ics_url` rejecting `localhost`, `*.localhost`, loopback, RFC1918/ULA, link-local, unspecified, and multicast IP addresses, validated redirects, enforced `2048`-char URL & `2 MB` body limits.
  - [`lib.rs`](../src-tauri/src/lib.rs): Added shortcut length/control validation + rollback on registration failure, tray IPC re-validation on `save_tray_files`, panic-free exit logging, and `get_diagnostics_report` (100% local, `<HOME>` redacted, zero network traffic).

### Performance, Contrast & Accessibility (`src/`, `vite.config.ts`, `scripts/`)
- [`vite.config.ts`](../vite.config.ts) & [`scripts/check-bundle-budget.mjs`](../scripts/check-bundle-budget.mjs): Configured vendor chunk splitting (`react-vendor`, `motion-vendor`, `i18n-vendor`) and enforced `<= 300.00 KB` total gzipped bundle budget in `scripts/check-all.sh` and CI.
- [`GlassSurface.css`](../src/glass/GlassSurface.css), [`tokens.css`](../src/glass/tokens.css), [`GlassSurface.tsx`](../src/glass/GlassSurface.tsx): Added light-wallpaper adaptive contrast scrim (`.bnotch-glass-contrast-scrim`), high-contrast border/opacity rules under `[data-high-contrast="true"]` / `prefers-contrast: more`, and visible `:focus-visible` focus rings.
- [`IslandContainer.tsx`](../src/components/IslandContainer.tsx) & [`SettingsApp.tsx`](../src/windows/SettingsApp.tsx): Added VoiceOver/Narrator `role="region"` landmark, keyboard toggle handling, polite `aria-live="polite"` announcer for state/media/calendar changes, **Check for Updates**, and **Copy Diagnostics** in `About`.

### CI/CD, Documentation & Release Tooling
- [`.github/workflows/ci.yml`](../.github/workflows/ci.yml): Matrix covering macOS `aarch64-apple-darwin`, macOS `x86_64-apple-darwin`, and Windows `x86_64-pc-windows-msvc` running `setup-mediaremote-adapter.sh`, `pnpm lint`, `typecheck`, `test`, `build`, `check-bundle-budget.mjs`, `cargo fmt --check`, `cargo clippy --all-targets -- -D warnings`, `cargo test`, and unsigned CI bundle verification.
- [`.github/workflows/release.yml`](../.github/workflows/release.yml) & [`scripts/generate-updater-manifest.mjs`](../scripts/generate-updater-manifest.mjs): Tag-triggered (`v*.*.*`) multi-arch release builder producing macOS `.dmg` (`arm64`/`x64`), Windows NSIS `.exe`, Windows portable `.zip`, signed `latest.json` updater manifest (with clean unsigned fallback when `TAURI_SIGNING_PRIVATE_KEY` is unset), and clearly documented OPTIONAL notarization / Authenticode sections.
- Complete release docs & generated notices: [`README.md`](../README.md), [`ARCHITECTURE.md`](ARCHITECTURE.md), [`RELEASING.md`](RELEASING.md), [`RELEASE_CHECKLIST.md`](RELEASE_CHECKLIST.md), [`DRAFT_RELEASE_NOTES_v0.1.0.md`](DRAFT_RELEASE_NOTES_v0.1.0.md), [`CONTRIBUTING.md`](../CONTRIBUTING.md), [`CODE_OF_CONDUCT.md`](../CODE_OF_CONDUCT.md), [`SECURITY.md`](../SECURITY.md), [`PRIVACY.md`](../PRIVACY.md), [`CHANGELOG.md`](../CHANGELOG.md), and auto-generated [`THIRD_PARTY_LICENSES.md`](../THIRD_PARTY_LICENSES.md) (26 direct npm packages, 540 Rust crates, `ungive/mediaremote-adapter v0.8.0`).

---

## 2. Verification Status & `needs human verification`

### Automated & Clean-Clone Checks Run After Final Code Edits
- `./scripts/check-all.sh`: **PASSED** (and confirmed clean-clone pass in `/tmp/bnotch-clean-clone`, `3m 32s`)
  - `pnpm lint`: 0 errors, 0 warnings
  - `pnpm typecheck`: 0 errors
  - `pnpm test`: **11 test files, 40 tests passed** (includes `axe-core` audit, `About` diagnostics/update controls, high-contrast/landmark/announcer assertions)
  - `pnpm build` + `node scripts/check-bundle-budget.mjs`: **181.54 KB gzip** across all JS/CSS chunks (`<= 300.00 KB` budget)
  - `cargo fmt --check`: passed
  - `cargo clippy --all-targets -- -D warnings`: passed (0 warnings)
  - `cargo test`: **35 unit tests passed** (including `atomic_write_recovers_from_truncated_main_file_via_bak`, `rotates_log_files_after_exceeding_max_bytes`, `rejects_non_http_and_internal_ics_urls_without_network`, `enforces_pipeline_input_and_step_limits`, `validates_tray_item_limits_and_paths`)
- `pnpm tauri build --no-sign --bundles app`: **PASSED** (`19.18 MiB` `BNotch.app` in both workspace and `/tmp/bnotch-clean-clone`).

### `needs human verification` (Required Before Final `v0.1.0` Promotion)
1. **macOS `.dmg` Packaging (`bundle_dmg.sh` on macOS 27 beta):** `tauri build --bundles app` succeeded cleanly, while `--bundles dmg` encountered `hdiutil: couldn't unmount "disk4" - Resource busy` on macOS `27.0.1` (`26A434`). Verify `.dmg` generation on GitHub `macos-latest` (`arm64` & `x64`).
2. **Physical Hardware Benchmarking ([`docs/PERF.md`](PERF.md)):** Idle CPU (`< 1%`), idle RAM (`< 80 MB`), wake-ups/s, Metal/DComp GPU utilization, `120 Hz` morph frame times on a notched Mac, external monitor multi-display routing (`Primary` / `Active` / `All`), and Windows 11 laptop battery / Acrylic (`Tier B`) / clean-clone NSIS + Portable ZIP verification.
3. **Interactive Screen Reader & Accessibility Pass:** Live VoiceOver (macOS) & Narrator (Windows) announcement clarity, dark vs bright wallpaper readability, and native `Reduce Motion` / `Reduce Transparency` / `Increase Contrast` toggles.
4. **Live Signed Auto-Update Flow:** Configure maintainer keys via `pnpm tauri signer generate` per [`docs/RELEASING.md`](RELEASING.md) and confirm `Settings -> About -> Check for Updates` resolves `latest.json` end-to-end.
5. **Visual Media Capture:** Capture real GIF/screen demos into `docs/screens/` to replace GIF placeholders in `README.md`.

---

## 3. Known Limitations & `v0.2` Roadmap

Known non-blocking P2/P3 enhancements are documented as actionable GitHub issue drafts in [`docs/issues/`](issues/001-real-audio-spectrum-visualizer.md):
1. [`001-real-audio-spectrum-visualizer.md`](issues/001-real-audio-spectrum-visualizer.md) — Opt-in FFT audio spectrum telemetry (`ScreenCaptureKit` / WASAPI loopback) driving Media Visualizer.
2. [`002-calendar-oauth-google-outlook.md`](issues/002-calendar-oauth-google-outlook.md) — PKCE OAuth2 integration for Google Calendar & Microsoft Graph on Windows without `.ics` links.
3. [`003-macos-volume-brightness-hud-capture.md`](issues/003-macos-volume-brightness-hud-capture.md) — Optional Accessibility HUD key capture (`NX_SYSDEFINED`) replacing stub HUD.
4. [`004-windows-11-acrylic-setwindowrgn-dcomp.md`](issues/004-windows-11-acrylic-setwindowrgn-dcomp.md) — Dynamic Win32/DirectComposition rounded window clipping synchronized with island `clipPath`.
5. [`005-multi-language-i18n-translations.md`](issues/005-multi-language-i18n-translations.md) — Community translation packs (`ja`, `de`, `fr`, `es`, `zh-Hans`, RTL layout audit) on top of the existing `i18next` scaffold.
6. [`006-dnd-rich-quicklook-video-thumbnails.md`](issues/006-dnd-rich-quicklook-video-thumbnails.md) — OS-native `QLThumbnailGenerator` / `IShellItemImageFactory` thumbnails for PDFs, videos, and Finder/Explorer items.
