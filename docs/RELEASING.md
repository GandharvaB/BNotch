# Releasing & Updater Signing Guide

BNotch ships via GitHub Actions ([`.github/workflows/release.yml`](../.github/workflows/release.yml)) whenever an annotated release tag matching `v*.*.*` (for example `v0.1.0` or `v0.1.0-rc.1`) is pushed.

## 1. Generating an Updater Signing Keypair

`tauri-plugin-updater` verifies update bundles locally using a minisign/Ed25519 keypair before installing updates:

```bash
pnpm tauri signer generate -w ~/.tauri/bnotch.key
```

> **NEVER commit `~/.tauri/bnotch.key` or your key password into git.**

1. Copy the generated public key content from `~/.tauri/bnotch.key.pub`.
2. Paste it into [`src-tauri/tauri.conf.json`](../src-tauri/tauri.conf.json) under `plugins.updater.pubkey`.
3. Add the **private key content** from `~/.tauri/bnotch.key` to GitHub repository secrets (**Settings → Secrets and variables → Actions**):
   - `TAURI_SIGNING_PRIVATE_KEY`: entire text contents of `~/.tauri/bnotch.key`
   - `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`: password you entered (if set)

When `TAURI_SIGNING_PRIVATE_KEY` is present in CI, `.github/workflows/release.yml` automatically signs `.app.tar.gz` (`arm64` + `x64`) and `-setup.exe` updater packages and runs `scripts/generate-updater-manifest.mjs` to publish `latest.json` alongside `.dmg`, NSIS `.exe`, and the Windows portable `.zip`.

When `TAURI_SIGNING_PRIVATE_KEY` is **not** set, the workflow falls back cleanly and builds unsigned release installers without failing.

## 2. Optional Code Signing & Notarization

Code signing certificates are optional in BNotch's release workflow so community forks and release candidates can build unsigned out of the box:

- **macOS Developer ID & Apple Notarization:** Uncomment the `APPLE_*` environment variables in `.github/workflows/release.yml` and populate `APPLE_CERTIFICATE`, `APPLE_CERTIFICATE_PASSWORD`, `APPLE_SIGNING_IDENTITY`, `APPLE_ID`, `APPLE_PASSWORD`, and `APPLE_TEAM_ID` in GitHub Secrets.
- **Windows Authenticode:** Configure `WINDOWS_CERTIFICATE` and `WINDOWS_CERTIFICATE_PASSWORD` (or Azure Trusted Signing) before the NSIS / portable ZIP packaging step in `.github/workflows/release.yml`.

See the main [README.md](../README.md#running-unsigned-builds-gatekeeper--smartscreen) for end-user instructions when launching unsigned builds.

## 3. Cutting a Release Tag

1. Verify every item on [`docs/RELEASE_CHECKLIST.md`](RELEASE_CHECKLIST.md).
2. Confirm version bumps match across `package.json`, `src-tauri/Cargo.toml`, `src-tauri/tauri.conf.json`, and `CHANGELOG.md`.
3. Create and push an annotated tag:

```bash
git tag -a v0.1.0 -m "BNotch v0.1.0"
git push origin main v0.1.0
```
