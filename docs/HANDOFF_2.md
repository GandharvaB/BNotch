# Prompt 2 Handoff — BNotch

**Milestone:** Prompt 2 of 5 (Island engine, compositor-only morphing, gestures, plugin registry + Clock/Timer demos, tiered Liquid Glass design system, `/glass-lab`)

---

## 1. What Exists

### Rust / Tauri v2 Updates (`src-tauri/`)
- [src-tauri/Cargo.toml](src-tauri/Cargo.toml): Added `NSProcessInfo`, `NSAccessibility`, `NSGraphics`, `NSResponder`, `NSView` features to `objc2-foundation`/`objc2-app-kit`, and `Win32_System_Registry`, `Win32_UI_Accessibility` to `windows` (zero new crates added).
- [src-tauri/tauri.conf.json](src-tauri/tauri.conf.json): Updated bundle identifier from `dev.bnotch.app` to `dev.bnotch.desktop` to eliminate macOS `.app` bundle extension warning.
- [src-tauri/src/types.rs](src-tauri/src/types.rs): Added `GlassTier` (`A | B | C`), `GlassCapabilities`, `GlassRegionConfig` plus serde unit tests.
- [src-tauri/src/platform/mod.rs](src-tauri/src/platform/mod.rs): Added `glass_capabilities` and `set_glass_region` to `PlatformBackend`, plus `on_accessibility_change` observer callback.
- [src-tauri/src/platform/macos.rs](src-tauri/src/platform/macos.rs):
  - Tier A native glass on `macOS 26+`: thin `objc2` wrapper around `NSGlassEffectView` inserted inside `WryWebViewParent` (`Below` `WKWebView`), hidden in `idle` (pure black pill) and dynamically sized/tinted/rounded during `peek` and `expanded`.
  - Reads `NSWorkspace` (`accessibilityDisplayShouldReduceTransparency`, `accessibilityDisplayShouldIncreaseContrast`, `accessibilityDisplayShouldReduceMotion`) and observes `NSWorkspaceAccessibilityDisplayOptionsDidChangeNotification`.
- [src-tauri/src/platform/windows.rs](src-tauri/src/platform/windows.rs):
  - Tier B native glass on Windows 11 (`RtlGetVersion` build `>= 22000`): toggles Tauri `EffectsBuilder::new().effect(Effect::Acrylic)` + `SetWindowRgn(CreateRoundRectRgn(...))` when peeking/expanded, clears both when `idle`, and immediately re-applies `WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE`.
  - Queries Windows `EnableTransparency`, `SPI_GETHIGHCONTRAST`, `SPI_GETCLIENTAREAANIMATION` and listens to `WM_SETTINGCHANGE` / `WM_THEMECHANGED` / `WM_SYSCOLORCHANGE`.
- [src-tauri/src/lib.rs](src-tauri/src/lib.rs): Exposes `glass_capabilities` and `set_glass_region` commands and emits `island://glass-capabilities`.

### Engine & Plugin API (`src/engine/`)
- [src/engine/stateMachine.ts](src/engine/stateMachine.ts): Pure state machine (`idle`, `compact(activityId)`, `expanded`, `peek`) handling all 11 events, configurable `10 s` inactivity timeout, quick peek on hover, `alwaysOpenOnHover`, `typingLock`, dismissed activities + configurable `autoReturnDismissed`, and `swipeLeft`/`swipeRight` navigation intents.
- [src/engine/gestures.ts](src/engine/gestures.ts): Hover-gated `GestureRecognizer` supporting trackpad/wheel and pointer drag swipes with configurable thresholds, cooldown coalescing, and `invertVertical` / `invertHorizontal`.
- [src/engine/registry.ts](src/engine/registry.ts): `PluginRegistry` for `ActivityPlugin` (`leading` & `trailing` slots, priority, timeout) and `WidgetPlugin` (`1..6` cell width, typed `settingsSchema`), persisted via `tauri-plugin-store` (with `localStorage` fallback in browser).
- [src/engine/demos/clockPlugin.tsx](src/engine/demos/clockPlugin.tsx) & [src/engine/demos/timerPlugin.tsx](src/engine/demos/timerPlugin.tsx): Self-contained `Clock` (`2c`, `12h/24h` + `showSeconds`) and `Demo Timer` (`4c` widget + compact live activity + `typingLock` label input).
- [src/engine/engineStore.ts](src/engine/engineStore.ts): Zustand coordinator managing machine state, inactivity/auto-return timers, gesture config, and registry hydration.

### Liquid Glass & Morph Container (`src/glass/`, `src/components/`)
- [src/glass/tokens.ts](src/glass/tokens.ts) & [src/glass/tokens.css](src/glass/tokens.css): Light/dark glass tokens, corner radii, spring constants, and CSS accessibility fallbacks.
- [src/glass/clipPaths.ts](src/glass/clipPaths.ts): Pure compositor `inset(...)` and hollow `path(evenodd, ...)` rim generators.
- [src/glass/SvgRefraction.tsx](src/glass/SvgRefraction.tsx) & [src/glass/GlassSurface.tsx](src/glass/GlassSurface.tsx): 6-layer stack (`backdrop` -> `refraction` -> `frost & tint` -> `inner shadow` -> pointer-tracking `specular rim` -> `content`) with pure `#000000` idle mode.
- [src/components/IslandContainer.tsx](src/components/IslandContainer.tsx), [src/components/CompactSlotView.tsx](src/components/CompactSlotView.tsx), [src/components/ExpandedWidgetGrid.tsx](src/components/ExpandedWidgetGrid.tsx): Shared `MotionValue`-driven container animating only `clip-path`, `transform`, and `opacity`, with throttled `rAF` `set_hit_rect` / `set_glass_region` reporting and `<MotionConfig reducedMotion>` support.
- [src/glass/GlassLab.tsx](src/glass/GlassLab.tsx): Dev-only `/glass-lab` route (dynamically imported in `DEV`, zero bytes in production) with sliders for every token, 4 wallpapers, a11y toggles, and an interactive **Gesture Test Harness**.

### Documentation & Tests
- [docs/GLASS.md](docs/GLASS.md), [docs/MANUAL_TEST_2.md](docs/MANUAL_TEST_2.md), [docs/PERF.md](docs/PERF.md).
- Vitest suites: [stateMachine.test.ts](src/test/stateMachine.test.ts) (7), [gestures.test.ts](src/test/gestures.test.ts) (5), [registry.test.ts](src/test/registry.test.ts) (2), [IslandShell.test.tsx](src/test/IslandShell.test.tsx) (3), [GlassLab.test.tsx](src/test/GlassLab.test.tsx) (1) — **18 tests total**.

---

## 2. Key Decisions

1. **Zero-new-crate `objc2` `NSGlassEffectView` wrapper:** Rather than adding `tauri-plugin-liquid-glass` (which applies glass across the full `720x320` window), `macos.rs` manages an `NSGlassEffectView` subview below `WKWebView` so `idle` stays pure `#000000` black and glass covers only the dynamic `peek` / `expanded` region.
2. **Compositor-only morphing via `clip-path` + `MotionValue`s:** Width, height, and corner radius morph via `inset(...) round ...` and hollow `path(evenodd, ...)` specular rim strings computed from `MotionValue` springs (`0.00214 ms / frame` in Node micro-benchmark) with zero per-frame React re-renders.
3. **Tree-shaken dev routes:** `/glass-lab` is lazy-loaded only when `import.meta.env.DEV` is true, keeping production frontend gzip size at **`125.96 KB`** (budget: `< 300 KB`).

---

## 3. Verification Status & Known Issues

### Passed Locally
- `pnpm lint` — **passed** (0 errors, 0 warnings)
- `pnpm typecheck` — **passed** (`tsc --noEmit`)
- `pnpm test` — **passed** (5 test files, 18 tests)
- `pnpm build` — **passed** (`dist/assets/index-oM4a9bls.js` `123.68 kB` gzip + CSS `2.02 kB` gzip + HTML `0.26 kB` gzip)
- `cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings` — **passed** (0 warnings)
- `cargo test --manifest-path src-tauri/Cargo.toml` — **passed** (12 tests)
- `pnpm tauri build --bundles app` — **passed** (`BNotch.app`, `11.34 MiB`)

### Known Issues & `needs human verification`
1. **DMG disk image creation in sandbox (`needs human verification`):** `pnpm tauri build` compiled the release binary and bundled `BNotch.app`, while `bundle_dmg.sh` (`hdiutil create`) failed inside the terminal sandbox (`Device not configured`). Run `pnpm tauri build` directly in Terminal to confirm DMG creation.
2. **Browser `/glass-lab` live preview & `/docs/screens/` screenshots (`needs human verification`):** Chrome remote debugging (`DevToolsActivePort`) was not active during this session, so the browser verifier could not attach to `http://localhost:5173/glass-lab` to inspect live WebGL/CSS visuals or save screenshots to `/docs/screens/` (`idle.png`, `peek.png`, `compact.png`, `expanded.png`, `glass-lab-light.png`). Enable `chrome://inspect/#remote-debugging` in Chrome or inspect manually via `pnpm dev`.
3. **Real-hardware macOS 26+ & Windows 11 native glass (`needs human verification`):** `NSGlassEffectView` behind `WKWebView`, Windows 11 `Effect::Acrylic` + `SetWindowRgn` clipping, Chromium WebView2 `feDisplacementMap` rendering/GPU cost, idle CPU/RAM (`< 1%` / `< 80 MB`), and live OS accessibility toggles all **need human verification** via [docs/MANUAL_TEST_2.md](docs/MANUAL_TEST_2.md).

---

## 4. Exact Commands

```bash
pnpm lint
pnpm typecheck
pnpm test
pnpm build
cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings
cargo test --manifest-path src-tauri/Cargo.toml
pnpm tauri build --bundles app
pnpm dev   # Open http://localhost:5173/glass-lab in browser for interactive lab
```
