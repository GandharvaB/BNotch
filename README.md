<p align="center">
  <img src="public/bnotch-logo.jpg" alt="BNotch" width="360" />
</p>

# BNotch

A free, open-source Dynamic Island desktop utility for macOS and Windows with a liquid glass aesthetic.

> **Status:** Prompt 4 of 5 — Full user-facing product: Media visualizers/marquee/flash, Calendar filters, Files Tray & top-edge Drop Area with safe non-shell Pipelines, Quick Widgets (`Notes`, `To-dos`, `Timer/Stopwatch/Pomodoro`, `Battery`, opt-in `Mirror`), separate accessible `Settings` window (`General`, `Gestures`, `Activities`, `Widgets`, `Files`, `Glass`, `About`), `active`/`all` multi-display support, global shortcut, and `i18next` (`en`).

## Stack

- **Shell & Native:** Tauri v2 + Rust (`objc2` on macOS, `windows` crate on Windows)
- **Frontend:** React + TypeScript + Vite
- **State & Motion:** Zustand + `motion` (`motion/react`)
- **Styling:** Plain CSS custom properties (no UI kit)
- **Package Manager:** `pnpm`

## Targets

- **macOS:** macOS 14+ (native `NSGlassEffectView` on macOS 26+)
- **Windows:** Windows 11 (Windows 10 best-effort)

## Development

```bash
pnpm install
pnpm tauri dev
```

Dev Glass Lab (browser preview):
```bash
pnpm dev
# Visit http://localhost:5173/glass-lab
```

## Verification

```bash
pnpm lint
pnpm typecheck
pnpm test
pnpm build
cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings
cargo test --manifest-path src-tauri/Cargo.toml
```

## Documentation

- [Specification](docs/SPEC.md)
- [Agent & Architecture Rules](AGENTS.md)
- [Liquid Glass Architecture](docs/GLASS.md)
- [Performance Report](docs/PERF.md)
- [Prompt 1 Manual Test Checklist](docs/MANUAL_TEST_1.md) & [Handoff 1](docs/HANDOFF_1.md)
- [Prompt 2 Manual Test Checklist](docs/MANUAL_TEST_2.md) & [Handoff 2](docs/HANDOFF_2.md)
- [Platform Services Architecture](docs/PLATFORM.md)
- [Prompt 3 Manual Test Checklist](docs/MANUAL_TEST_3.md) & [Handoff 3](docs/HANDOFF_3.md)
- [Prompt 4 Manual Test Checklist](docs/MANUAL_TEST_4.md) & [Handoff 4](docs/HANDOFF_4.md)

## License

[MIT](LICENSE)
