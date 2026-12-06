# BNotch `v0.1.0` Release Checklist

## Automated Pre-Release Gates

- [x] `pnpm lint` passes with zero errors/warnings
- [x] `pnpm typecheck` passes with strict TypeScript enabled
- [x] `pnpm test` passes across all unit, integration, and `axe-core` accessibility suites
- [x] `pnpm build` completes cleanly with bundle gzip total under `300 KB` (`scripts/check-bundle-budget.mjs`)
- [x] `cargo fmt --manifest-path src-tauri/Cargo.toml --check` passes
- [x] `cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings` passes cleanly
- [x] `cargo test --manifest-path src-tauri/Cargo.toml` passes cleanly
- [x] Clean-clone build on macOS succeeds from `README.md` instructions alone (`v0.1.0-rc.1`)
- [x] Zero private keys, tokens, or secrets committed in working tree or git history
- [x] `THIRD_PARTY_LICENSES.md` freshly regenerated (`scripts/generate-licenses.mjs`)

## Manual Hardware & Maintainer Gates Before Final `v0.1.0` Promotion

- [ ] Verify idle CPU/RAM, hover/morph GPU frame times, and notch docking on physical notched Mac (`needs human verification` — see `docs/PERF.md` & `docs/MANUAL_TEST_*.md`)
- [ ] Verify multi-display `Active` and `All` mode anchoring across built-in + external displays (`needs human verification`)
- [ ] Clean-clone build & install test on Windows 11 laptop + battery power telemetry (`needs human verification`)
- [ ] Configure `TAURI_SIGNING_PRIVATE_KEY` (+ matching `pubkey` in `src-tauri/tauri.conf.json`) if shipping auto-updates with `latest.json`
- [ ] Replace GIF placeholders in `README.md` with captured screen recordings under `docs/screens/`
