# BNotch

A free, open-source Dynamic Island desktop utility for macOS and Windows with a liquid glass aesthetic.

> **Status:** Prompt 1 of 5 — Window shell, cross-platform Rust traits, notch/display positioning, selective click-through, system tray, and React + Motion hover stub.

## Stack

- **Shell & Native:** Tauri v2 + Rust (`objc2` on macOS, `windows` crate on Windows)
- **Frontend:** React + TypeScript + Vite
- **State & Motion:** Zustand + `motion` (`motion/react`)
- **Styling:** Plain CSS custom properties (no UI kit)
- **Package Manager:** `pnpm`

## Targets

- **macOS:** macOS 14+ (native liquid glass reserved for macOS 26+)
- **Windows:** Windows 11 (Windows 10 best-effort)

## Development

```bash
pnpm install
pnpm tauri dev
```

## Verification

```bash
pnpm lint
pnpm typecheck
pnpm test
cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings
cargo test --manifest-path src-tauri/Cargo.toml
```

## Documentation

- [Specification](docs/SPEC.md)
- [Agent & Architecture Rules](AGENTS.md)
- [Prompt 1 Manual Test Checklist](docs/MANUAL_TEST_1.md)
- [Prompt 1 Handoff](docs/HANDOFF_1.md)

## License

[MIT](LICENSE)
