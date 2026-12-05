<p align="center">
  <img src="public/bnotch-logo.jpg" alt="BNotch" width="360" />
</p>

# BNotch

A free, open-source Dynamic Island desktop utility for macOS and Windows with a liquid glass aesthetic.

> **Status:** Prompt 2 of 5 — Island engine (`idle` / `peek` / `compact` / `expanded`), compositor-only spring morphing, gestures, plugin registry (Clock & Timer demos), and tiered Liquid Glass design system.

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

## License

[MIT](LICENSE)
