# Performance & Footprint Report — BNotch `v0.1.0-rc.1`

**Measured Host Environment:** MacBook (`arm64`, macOS `27.0.1` Build `26A434`), Node `v22.15.0`, Vite `v7.3.8`, Rust `1.100.1` (`CARGO_INCREMENTAL=0`).

---

## 1. Frontend Bundle & CI Budget (`scripts/check-bundle-budget.mjs`)

Chunk splitting in [`vite.config.ts`](../vite.config.ts) (`react-vendor`, `motion-vendor`, `i18n-vendor`) plus dynamic lazy imports (`SettingsApp`, quick widgets, dev-only `GlassLab`) eliminated the `> 500 kB` chunk warning and keeps every production asset inside the CI-enforced `300.00 KB` gzip ceiling:

| Bundle Asset | Raw Size (`1024 B = 1 KB`) | Gzip Size | Notes |
| --- | --- | --- | --- |
| `index-*.js` (Island core + stores) | `334.48 KB` (`342.50 kB` Vite) | `99.79 KB` | Includes island state machine, providers, glass core |
| `motion-vendor-*.js` | `126.74 KB` | `41.71 KB` | Cached Motion spring runtime |
| `i18n-vendor-*.js` | `63.12 KB` | `21.09 KB` | `i18next` + `react-i18next` |
| `SettingsApp-*.js` & `.css` | `31.18 KB` | `7.80 KB` | Loaded only when `?window=settings` opens |
| `FilesTrayWidget-*.js` | `4.45 KB` | `1.75 KB` | Lazy-loaded widget chunk |
| `react-vendor-*.js` | `3.88 KB` | `1.41 KB` | React runtime entry chunk |
| `NotesWidget` / `MirrorWidget` / `TodosWidget` / `BatteryWidget` / `notesTodosStore` | `10.46 KB` | `4.11 KB` | Lazy-loaded quick widget chunks |
| `index-*.css` + `index-*.js` | `17.43 KB` | `3.91 KB` | Plain CSS variables + entry loader |
| **Total Production JS + CSS** | **`591.73 KB`** | **`181.54 KB`** | **PASS** (CI gate `<= 300.00 KB` gzip, `39.5%` headroom) |

> Note: Dev-only `/glass-lab` ([src/glass/GlassLab.tsx](../src/glass/GlassLab.tsx)) remains guarded by `import.meta.env.DEV` and is tree-shaken out of production builds.

---

## 2. Native Binary, Clean-Clone Build & Package Size

Measured on macOS `arm64` with `--no-sign --bundles app` (after running `./scripts/setup-mediaremote-adapter.sh` with universal `arm64 + x86_64` `clang` build):

| Metric / Artifact | Measured Result |
| --- | --- |
| `src-tauri/target/release/bnotch` Mach-O binary | `19,635,792` bytes (`18.73 MiB`) |
| `BNotch.app` release bundle (includes `mediaremote-adapter.pl`, `MediaRemoteAdapter.framework`, assets, icons) | `19.18 MiB` (`tauri build` reported size) |
| Clean-clone `pnpm install --frozen-lockfile` + `mediaremote-adapter v0.8.0` (`arm64` + `x86_64`) | `49s` total |
| Clean-clone `./scripts/check-all.sh` (lint, typecheck, 40 Vitest + `axe-core` tests, Vite build, bundle check, `cargo fmt --check`, `cargo clippy -D warnings`, 35 Cargo tests) | `3m 32s` (`exit 0`) |
| Clean-clone release `pnpm tauri build --no-sign --bundles app` | `2m 50s` (`19.18 MiB` bundle) |

> **macOS 27 `bundle_dmg.sh` note (`needs human verification`):** While `BNotch.app` packaged cleanly (`exit 0`), `tauri build --bundles dmg` on macOS `27.0.1` (`26A434`) failed in `bundle_dmg.sh` during interstitial unmount (`hdiutil: couldn't unmount "disk4" - Resource busy`). Standard macOS CI runners (`macos-latest` on macOS 14/15) must confirm `.dmg` creation on tag builds.

---

## 3. Architecture Budgets & JS Micro-Benchmarks

- **0-Hz Idle Cursor Poller:** `HitTestController` (`src-tauri/src/hit_test.rs`) sleeps indefinitely on a `Condvar` whenever the pointer leaves the fixed `720x320` window bounds, waking only on OS mouse-entered / drag events and polling at `<= 60 Hz` while hovered inside bounds.
- **Zero Per-Frame React State:** Shape morphing (`clipPath`, `rimClipPath`, `scaleTransform`) and pointer specular highlights update through Motion `MotionValue` springs directly, flushing throttled `set_hit_rect` and `set_glass_region` calls on `rAF` (`> 0.35 px` delta threshold).
- **Micro-Benchmark Baseline (Node v22, `arm64`, 10,000 iterations, carried from Prompt 2):**
  - `insetClipPath` + `rimRingClipPath`: `0.00214 ms / frame`
  - `transitionIsland`: `0.00020 ms / event`
  - `GestureRecognizer.handleWheel`: `0.00012 ms / event`

---

## 4. Physical Hardware Profiling Matrix (`needs human verification`)

The following hardware-dependent runtime telemetry targets **could not be measured on real multi-OS/multi-display devices in this session** and remain **`needs human verification`**:

| Test Environment | Metrics Required | Budget Target | Status | How to Verify |
| --- | --- | --- | --- | --- |
| **Notched MacBook (`arm64` / `x64`)** | Idle CPU, Idle RAM (`BNotch` + WebView helper), wake-ups/s, Metal GPU utilization, `120 Hz` ProMotion morph frame time, `NSGlassEffectView` Tier A smoothness | Idle CPU `< 1%`; Idle RAM `< 80 MB`; Frame time `< 8.3 ms` (`120 Hz`) | `needs human verification` | Launch `BNotch.app`; observe Activity Monitor (`Energy` / `Memory` / `CPU`) for 60 s outside top `720x320`, then record Xcode Instruments Metal / Time Profiler during morphs and `MANUAL_TEST_1..4`. |
| **External Monitor (macOS, non-notched / multi-DPI)** | Display-mode switching (`Primary`, `Active`, `All`), multi-window memory overhead, drag-across-monitor coordinates | Clean top-center anchoring; `< 1%` idle CPU | `needs human verification` | Attach external display (`1440p`/`4K`), test Settings `General -> Display Mode`, verify cursor transition between displays. |
| **Windows 11 Laptop on Battery (`x64`)** | Clean-clone build, NSIS install & Portable ZIP launch, idle CPU & battery drain, RAM footprint, DWM Acrylic (`Tier B`) + SVG refraction GPU cost, GSMTC media latency | Idle CPU `< 1%`; Idle RAM `< 80 MB`; Frame time `< 16.6 ms` (`60 Hz`) | `needs human verification` | Follow Windows clean-clone steps in `README.md`, inspect Task Manager & `powercfg /energy` on battery, verify `MANUAL_TEST_1..4`. |
| **macOS `.dmg` Packaging on CI** | Verify `bundle_dmg.sh` produces `.dmg` cleanly on GitHub `macos-latest` | Exit `0` for `arm64` & `x64` `.dmg` | `needs human verification` | Trigger `CI` workflow push/tag and confirm both macOS `.dmg` artifacts attach cleanly. |
