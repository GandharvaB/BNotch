# AGENTS.md — BNotch Engineering & Contribution Rules

## 1. Architecture Rules

1. **Strict OS Isolation:** ALL OS-specific code MUST live behind Rust traits in `src-tauri/src/platform/{mod,macos,windows}.rs`.
   - Core modules (`positioning.rs`, `hit_test.rs`, `settings.rs`, `tray.rs`, `lib.rs`) may only consume OS-agnostic structs (`LogicalPoint`, `LogicalSize`, `LogicalRect`, `DisplayInfo`, `IslandLayout`) and the `PlatformBackend` trait.
   - Never gate `#[cfg(target_os = ...)]` AppKit or Win32 calls inside `lib.rs`, `positioning.rs`, or `hit_test.rs`.
2. **Fixed Window Geometry:** Keep the native island window at a fixed logical size (`720x320` px). Never resize or hide the native window to collapse the island; collapsed means transparent pixels and click-through enabled (`ignore_cursor_events = true`).
3. **Selective Click-Through Invariant:**
   - The frontend reports its interactive bounds via `set_hit_rect`.
   - The Rust cursor-position poller runs at max `60 Hz` and is active **only while the cursor is inside the `720x320` window bounds**.
   - On Windows, immediately re-apply `WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE` (and ensure `WS_EX_APPWINDOW` stays cleared) after every `set_ignore_cursor_events` toggle.

## 2. Coding Rules

- **Rust:**
  - `cargo clippy --all-targets -- -D warnings` must pass with zero warnings.
  - Prefer small, single-purpose modules and functions with shallow nesting.
  - Never panic on recoverable OS or IPC errors (avoid `.unwrap()` in runtime paths).
- **Frontend (React + TypeScript):**
  - `strict: true` TypeScript; no `any` escapes without justification.
  - State lives in Zustand (`src/store/`).
  - Springs use `motion` (`motion/react`).
  - Styling uses plain CSS variables (`src/styles/tokens.css`). Do NOT add Tailwind, component libraries, or UI kits.

## 3. Performance Budget

- **Idle CPU:** `< 1%` (no 60 Hz polling when cursor is outside the island window bounds).
- **Idle RAM:** `< 80 MB` total process footprint.

## 4. Intellectual Property & Dependencies

- **Original Work Only:** Never copy third-party commercial app code, assets, icons, product names, copy, or exact layouts.
- **Ask Before Adding Dependencies:** Do not add crates or npm packages outside the approved stack (`tauri` v2 + `store` + `autostart`, `react`, `zustand`, `motion`, `vitest`, `eslint`, `prettier`, `objc2` family, `windows` crate, and standard Vite/TS glue) without explicit user approval.

## 5. Testing & Commit Rules

- Every PR/milestone must pass:
  - `cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings`
  - `cargo test --manifest-path src-tauri/Cargo.toml`
  - `pnpm lint`
  - `pnpm typecheck`
  - `pnpm test`
- Use **Conventional Commits** (`feat:`, `fix:`, `docs:`, `chore:`, `ci:`, `test:`, `refactor:`).
- Hardware-dependent native behaviors that cannot be automated in headless CI must be documented in `docs/MANUAL_TEST_*.md` and flagged `needs human verification` in `docs/HANDOFF_*.md`.
