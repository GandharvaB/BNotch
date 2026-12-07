# Contributing to BNotch

Thank you for contributing to BNotch (**Developed by "BELLI"**)!

## Prerequisites

- **Node.js** 22+ and **pnpm** 10 (`corepack enable`)
- **Rust toolchain** (1.77+, with `rustfmt` and `clippy`)
- **macOS builds:** Xcode Command Line Tools + optional `cmake` (falls back to `/usr/bin/clang`)
- **Windows builds:** Visual Studio C++ Build Tools & WebView2 Runtime

## Local Setup

```bash
git clone https://github.com/GandharvaB/BNotch.git
cd BNotch
pnpm install --frozen-lockfile
# macOS only (downloads pinned mediaremote-adapter v0.8.0 BSD-3-Clause):
bash ./scripts/setup-mediaremote-adapter.sh
```

## Architecture & Coding Rules

Please read [`AGENTS.md`](AGENTS.md) before opening a PR. In particular:

1. **Strict OS Isolation:** All macOS (`objc2`) and Windows (`windows`) APIs live strictly under `src-tauri/src/platform/{mod,macos,windows}.rs`. Core modules (`lib.rs`, `positioning.rs`, `hit_test.rs`, `settings.rs`, `tray.rs`, `files_tray.rs`, `pipelines.rs`) remain OS-agnostic.
2. **Fixed Overlay Geometry:** The island window stays fixed at `720x320` logical px; collapse toggles click-through rather than resizing the native window.
3. **No Unapproved Dependencies or Secrets:** Never add dependencies outside the documented stack without maintainer sign-off, and never commit signing keys or credentials.
4. **Conventional Commits:** Prefix commit messages with `feat:`, `fix:`, `docs:`, `chore:`, `ci:`, `test:`, or `refactor:`.

## Verification Before Opening a PR

Run the full automated check suite:

```bash
./scripts/check-all.sh
```

That runs `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`, `node scripts/check-bundle-budget.mjs`, `cargo fmt --check`, `cargo clippy --all-targets -- -D warnings`, and `cargo test`.

If your change affects hardware notch geometry, external monitors, native media controls, or drag-and-drop shell behavior, document manual test results cleanly using the checklists under `docs/MANUAL_TEST_*.md`.
