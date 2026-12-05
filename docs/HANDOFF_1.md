# Prompt 1 Handoff — BNotch

**Milestone:** Prompt 1 of 5 (Window shell, OS traits, positioning, selective click-through, tray, store, CI, React stub)

---

## 1. What Exists

### Repository & Documentation
- [LICENSE](LICENSE): MIT License.
- [.gitignore](.gitignore): Ignores `node_modules/`, `dist/`, `src-tauri/target/`, `src-tauri/gen/schemas/`, and editor/OS files.
- [README.md](README.md): Project overview, stack, development & verification commands.
- [AGENTS.md](AGENTS.md): Architecture, coding, performance budget, dependency, IP, and commit rules.
- [docs/SPEC.md](docs/SPEC.md): Product scope, `idle`/`compact`/`expanded` states, 5-prompt roadmap, macOS-vs-Windows API table, non-goals.
- [docs/MANUAL_TEST_1.md](docs/MANUAL_TEST_1.md): Real-hardware QA checklist for macOS and Windows.
- [.github/workflows/ci.yml](.github/workflows/ci.yml): Matrix workflow (`macos-latest`, `windows-latest`) running frontend checks, Rust clippy/tests, and `pnpm tauri build`.
- [scripts/generate-icons.py](scripts/generate-icons.py) & [scripts/check-all.sh](scripts/check-all.sh): Original geometric BNotch icon generator and local verification runner.

### Rust / Tauri v2 Backend (`src-tauri/`)
- [src-tauri/tauri.conf.json](src-tauri/tauri.conf.json) & [src-tauri/capabilities/default.json](src-tauri/capabilities/default.json): Fixed `720x320` transparent, undecorated, always-on-top, non-focusing, shadowless `island` window with `store` and `autostart` capabilities.
- [src-tauri/src/types.rs](src-tauri/src/types.rs): OS-agnostic structs (`LogicalPoint`, `LogicalSize`, `LogicalRect`, `DisplayInfo`, `DisplayMode`, `IslandLayout`).
- [src-tauri/src/platform/mod.rs](src-tauri/src/platform/mod.rs): `PlatformBackend` trait — strict OS isolation boundary.
- [src-tauri/src/platform/macos.rs](src-tauri/src/platform/macos.rs): `objc2` / `objc2-app-kit` implementation (`NSApplicationActivationPolicy::Accessory`, zero-ivar non-activating `NSWindow` runtime subclass, `NSMainMenuWindowLevel + 3`, `CanJoinAllSpaces | FullScreenAuxiliary | Stationary | IgnoresCycle`, `NSScreen` `safeAreaInsets` + `auxiliaryTopLeftArea` / `auxiliaryTopRightArea`, Cocoa-to-top-left coordinate conversion, `NSApplicationDidChangeScreenParametersNotification` + `NSWorkspaceDidWakeNotification`, `NSEvent` global mouse-move monitor).
- [src-tauri/src/platform/windows.rs](src-tauri/src/platform/windows.rs): `windows` crate implementation (`WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE` with `WS_EX_APPWINDOW` cleared, `HWND_TOPMOST`, re-applied after every `set_ignore_cursor_events` toggle, `EnumDisplayMonitors` + `GetMonitorInfoW` + `GetDpiForMonitor` DPI-aware topology, `HWND_MESSAGE` watcher for `WM_DISPLAYCHANGE` / `WM_DPICHANGED` / `WM_POWERBROADCAST`).
- [src-tauri/src/positioning.rs](src-tauri/src/positioning.rs): Pure-Rust layout calculation + unit tests for notched MacBook, no-notch 1080p, HiDPI scaling, multi-monitor primary selection, and negative-origin displays.
- [src-tauri/src/hit_test.rs](src-tauri/src/hit_test.rs): `HitTestController` (`set_hit_rect`, max `60 Hz` poller active strictly while cursor is inside the `720x320` window bounds, plus pure unit tests).
- [src-tauri/src/settings.rs](src-tauri/src/settings.rs): `tauri-plugin-store` persistence for `display` (`primary | active | all`, defaulting to `primary`; only `primary` implemented).
- [src-tauri/src/tray.rs](src-tauri/src/tray.rs): System tray with `Hide BNotch` / `Show BNotch` (toggles transparent + click-through without hiding/resizing the native window), `Settings...` (stub), `Launch at login` (`tauri-plugin-autostart`), and `Quit BNotch`.
- [src-tauri/src/lib.rs](src-tauri/src/lib.rs): Wires `PlatformBackend`, `HitTestController`, `settings`, `tray`, commands (`set_hit_rect`, `get_island_layout`, `get_display_mode`, `set_display_mode`), and reposition callbacks.

### Frontend Stub (`src/`)
- [src/styles/tokens.css](src/styles/tokens.css) & [src/styles/global.css](src/styles/global.css): Plain CSS custom properties and transparent root canvas.
- [src/store/islandStore.ts](src/store/islandStore.ts): Zustand store for `islandState`, `visible`, `hovered`, `displayMode`, `layout`, `hitRect`.
- [src/components/IslandShell.tsx](src/components/IslandShell.tsx): Black pill expanding into a rounded rectangle on hover via `motion/react` spring physics (`<MotionConfig reducedMotion="user">`), reporting interactive bounds via `set_hit_rect`.
- [src/components/DebugOverlay.tsx](src/components/DebugOverlay.tsx): Dev-only overlay showing `screen`, `notch`, and `hit` rects.
- [src/test/islandStore.test.ts](src/test/islandStore.test.ts) & [src/test/IslandShell.test.tsx](src/test/IslandShell.test.tsx): Vitest unit & component tests (6 tests total).

---

## 2. Key Architectural Decisions

1. **Zero-ivar `NSWindow` runtime subclass on macOS:** Instead of adding an unapproved third-party crate (`tauri-nspanel`) or risking ivar layout mismatch with `object_setClass(..., NSPanel)`, `macos.rs` registers a zero-ivar runtime subclass of Tauri's `NSWindow` class overriding `canBecomeKeyWindow` and `canBecomeMainWindow` to return `NO`.
2. **Event-driven cursor wake on macOS vs coarse entry wake on Windows:**
   - On macOS, `NSEvent::addGlobalMonitorForEventsMatchingMask` wakes the `HitTestController` thread when the mouse moves, keeping polling at `0 Hz` outside the `720x320` window bounds and `<= 60 Hz` only while inside bounds.
   - On Windows, `needs_coarse_cursor_wake()` uses a lightweight `100 ms` (`10 Hz`) `GetCursorPos` boundary check while outside `720x320`, ramping to `<= 60 Hz` only while inside window bounds, and re-applies `WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE` after every `set_ignore_cursor_events` toggle.
3. **Original geometric icons:** Generated programmatically via [scripts/generate-icons.py](scripts/generate-icons.py) (`32x32.png`, `128x128.png`, `128x128@2x.png`, `icon.ico`, `icon.icns`) with zero external assets.

---

## 3. Verification Status & Known Gaps

### Verified Locally
- `pnpm lint` — **passed** (0 errors, 0 warnings)
- `pnpm typecheck` — **passed** (`tsc --noEmit`)
- `pnpm test` — **passed** (2 test files, 6 tests)
- `pnpm build` — **passed** (`vite build`)
- `rustfmt --edition 2021 --check` — **passed** across all Rust source files
- Prettier formatting check/write — **passed** across frontend & JSON config files

### Not Verified Locally (`needs human verification`)
1. **Rust compilation, clippy, Rust unit tests, and Tauri bundle (`needs human verification`):**
   - `cargo fetch` succeeded (`Cargo.lock` generated), **however `/System/Volumes/Data` on this machine has only ~297 MiB of free space**, which is insufficient for `src-tauri/target/` compilation (~1.5–2.5 GB required for Tauri v2 + `objc2` + `wry`/`tao`).
   - Consequently, `cargo clippy --all-targets -- -D warnings`, `cargo test`, `pnpm tauri dev`, and `pnpm tauri build` were **not executed locally** and **need human verification** (either locally after freeing ~3 GB disk space, or via GitHub Actions on `macos-latest` and `windows-latest`).
2. **Live browser preview of the React stub (`needs human verification`):**
   - Invoking the browser agent against `http://localhost:5173/` failed because Chrome remote debugging (`DevToolsActivePort`) is not active on this machine. Hover expansion and dev overlay rendering were verified in `jsdom` via Vitest ([src/test/IslandShell.test.tsx](src/test/IslandShell.test.tsx)), while live Chrome visual inspection **needs human verification**.
3. **All real-hardware native OS behaviors (`needs human verification`):**
   - Notch alignment (`safeAreaInsets` + `auxiliaryTopLeftArea`/`auxiliaryTopRightArea`), non-activating focus on macOS & Windows, selective click-through, Dock/Cmd-Tab/Taskbar/Alt-Tab hiding, Spaces & fullscreen overlay behavior, sleep/wake, monitor hotplug/DPI changes, and tray `Launch at login` all **need human verification** using [docs/MANUAL_TEST_1.md](docs/MANUAL_TEST_1.md).
4. **Windows compilation (`needs human verification`):**
   - `rustup target add x86_64-pc-windows-msvc` failed with `No space left on device (os error 28)`, so `src-tauri/src/platform/windows.rs` has not yet been compiled against Win32 headers; CI (`windows-latest`) or a Windows PC will verify it.

---

## 4. Exact Commands

### Frontend Checks (verified locally)
```bash
pnpm install
pnpm lint
pnpm typecheck
pnpm test
pnpm build
```

### Rust & Tauri Checks (run after freeing ~3 GB disk space or in CI)
```bash
cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings
cargo test --manifest-path src-tauri/Cargo.toml
pnpm tauri dev
pnpm tauri build
```

### Live Browser Preview (React stub only)
```bash
pnpm dev
# Open http://localhost:5173/ in Chrome/Edge
```
