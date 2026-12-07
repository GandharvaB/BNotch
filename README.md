<p align="center">
  <img src="public/bnotch-logo.jpg" alt="BNotch" width="360" />
</p>

# BNotch

**Developed by "BELLI"**

A free, open-source, privacy-first Dynamic Island desktop utility for macOS and Windows built with Tauri v2, React, Motion, and a multi-tier liquid glass surface.

> **Release Status:** `v0.1.0-rc.1` — Hardened, packaged, and ready for final multi-hardware manual verification (`docs/HANDOFF_5.md`). Zero telemetry; zero dark patterns; 100% original code.

---

## Feature Demos (GIF Placeholders)

- `[GIF Placeholder — Idle Pill & Notch Docking -> Hover Peek -> Spring Morph Expanded Island]`
- `[GIF Placeholder — Media Visualizer (Bars / Waves / Pulse) & Artwork Palette Sync]`
- `[GIF Placeholder — Top-Edge Drag Drop Area & Non-Shell Quick Pipelines]`
- `[GIF Placeholder — Standalone 7-Tab Settings Window & Liquid Glass Live Preview]`

---

## Installing BNotch (Prebuilt Binaries)

Download the artifact for your platform from [GitHub Releases](https://github.com/GandharvaB/BNotch/releases):

| Platform | Package | Architecture | Notes |
| --- | --- | --- | --- |
| **macOS** | `.dmg` | Apple Silicon (`arm64`) / Intel (`x64`) | Drag **BNotch.app** into **Applications** |
| **Windows 11 / 10** | `-setup.exe` | `x64` | NSIS per-user/machine installer + optional auto-updates |
| **Windows 11 / 10 (Portable)** | `-x64-portable.zip` | `x64` | Extract and run `BNotch.exe` with no installer required |

### Running Unsigned Builds (Gatekeeper & SmartScreen)

By default, community builds without an Apple Developer ID or Windows Authenticode certificate ship **unsigned** (while still supporting signed Tauri updater checks when maintainers set `TAURI_SIGNING_PRIVATE_KEY`):

- **macOS Gatekeeper ("Apple could not verify BNotch is free of malware"):**
  1. Open **Applications** in Finder.
  2. **Right-click** (or Control-click) **BNotch.app** and choose **Open**, then click **Open**.
  3. On macOS Sequoia (`15+`), if blocked on first launch, open **System Settings → Privacy & Security**, scroll to the security notice for **BNotch**, and click **Open Anyway**.
- **Windows SmartScreen ("Windows protected your PC"):**
  1. Click **More info** inside the SmartScreen dialog.
  2. Click **Run anyway** to launch BNotch.

See [docs/RELEASING.md](docs/RELEASING.md) if you are maintaining your own signed fork.

---

## Building From Source (Clean Clone)

### Prerequisites

- **Node.js 22+** & **pnpm 10** (`corepack enable`)
- **Rust toolchain (1.77+)** (`clippy` and `rustfmt` components installed)
- **macOS:** Xcode Command Line Tools (`xcode-select --install`); optional `cmake` (`scripts/setup-mediaremote-adapter.sh` falls back automatically to `/usr/bin/clang`)
- **Windows:** Visual Studio C++ Build Tools + Edge WebView2 Runtime

### macOS

```bash
git clone https://github.com/GandharvaB/BNotch.git
cd BNotch
pnpm install --frozen-lockfile
bash ./scripts/setup-mediaremote-adapter.sh
bash ./scripts/check-all.sh
pnpm tauri build
```

> **Note:** On macOS, `setup-mediaremote-adapter.sh` downloads `ungive/mediaremote-adapter` `v0.8.0` (`BSD-3-Clause`) for macOS 15.4+ Now Playing integration and builds a universal `arm64 + x86_64` framework into `src-tauri/resources/mediaremote-adapter/`. Because Apple restricts direct MediaRemote usage outside Mac App Store apps, BNotch distributes directly outside the Mac App Store and also falls back automatically to AppleScript (`Music.app` / `Spotify`).

### Windows (PowerShell)

```powershell
git clone https://github.com/GandharvaB/BNotch.git
cd BNotch
pnpm install --frozen-lockfile
pnpm lint
pnpm typecheck
pnpm test
pnpm build
node scripts/check-bundle-budget.mjs
cargo fmt --manifest-path src-tauri/Cargo.toml --check
cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings
cargo test --manifest-path src-tauri/Cargo.toml
pnpm tauri build
```

Dev Glass Lab (browser-only visual workbench with no native build required):

```bash
pnpm dev
# Open http://localhost:5173/glass-lab
```

---

## Permissions Explained (All Opt-In)

BNotch **never prompts for OS permissions on first launch** and transmits **zero telemetry**.

| Permission | Feature | Required? | Scope & Privacy |
| --- | --- | --- | --- |
| **Calendar (`EventKit`)** | Upcoming Calendar widget & compact reminder pill | Opt-in only | Read-only local event query when Calendar widget is enabled (`macOS`). Windows uses user-configured `.ics` URLs directly. |
| **Camera** | Webcam Mirror quick widget | Opt-in only | Accessed only after clicking "Request Camera Access" inside Mirror (`NSCameraUsageDescription` on macOS); frames never leave memory or get saved/uploaded. |
| **System Events / AppleScript** | Fallback Now Playing (`Music` / `Spotify`) | macOS only, if adapter absent | Queries current track metadata and triggers play/pause/skip only when active. |
| **Network (User-Initiated)** | `.ics` calendar subscriptions & Update checks | Opt-in only | `.ics` feeds validate URL scheme (`http`/`https`), size (`<= 2 MB`), and block loopback/private/link-local hosts. **Copy Diagnostics** stays 100% offline. |

---

## FAQ

**Does BNotch work on Macs without a hardware notch or on external monitors?**
Yes. Displays without a hardware notch fall back to a centered pill anchored at `top: 6px`. In **Settings → General**, choose `Primary`, `Active (follows cursor)`, or `All Displays`.

**Why isn't BNotch in the Mac App Store?**
macOS 15.4+ blocks third-party processes from calling `MediaRemote.framework` directly. BNotch bundles `ungive/mediaremote-adapter` (`BSD-3-Clause`, invoked cleanly via system `/usr/bin/perl`) outside App Store sandboxing. See [`docs/PLATFORM.md`](docs/PLATFORM.md).

**Can a Files Tray pipeline run shell scripts?**
No. Built-in and user pipelines run only typed Rust file actions (`CopyToFolder`, `ZipArchive`, `RenamePattern`, `OpenWithApp`) with absolute-path sanitization, `..` traversal rejection, and a blocked script extension list (`.sh`, `.command`, `.bat`, `.ps1`, `.vbs`, etc.).

**Where are settings and logs stored, and how does crash recovery work?**
Settings live locally under your OS app data directory (`settings.json` and `settings.v2.json`) and save atomically via temp file + `sync_all` + `.bak` fallback recovery. Local logs rotate cleanly at `512 KB` × 3 files under `<app_data_dir>/logs/bnotch.log`.

**Does auto-update work out of the box?**
Update verification uses `tauri-plugin-updater` and requires maintainers to sign release manifests (`latest.json`) with the project's `TAURI_SIGNING_PRIVATE_KEY` GitHub secret. See [`docs/RELEASING.md`](docs/RELEASING.md).

---

## Documentation

- [Architecture Overview](docs/ARCHITECTURE.md)
- [Specification](docs/SPEC.md) & [Agent Rules](AGENTS.md)
- [Liquid Glass Architecture](docs/GLASS.md) & [Platform Services](docs/PLATFORM.md)
- [Security Audit (`docs/AUDIT.md`)](docs/AUDIT.md) & [Performance Report (`docs/PERF.md`)](docs/PERF.md)
- [Releasing & Updater Signing Guide](docs/RELEASING.md) & [Release Checklist](docs/RELEASE_CHECKLIST.md)
- [Handoff 5 & Manual Checklists](docs/HANDOFF_5.md)
- [Contributing](CONTRIBUTING.md) · [Code of Conduct](CODE_OF_CONDUCT.md) · [Security Policy](SECURITY.md) · [Privacy](PRIVACY.md) · [Changelog](CHANGELOG.md)

## License

[MIT](LICENSE) — Copyright © 2026 BELLI (`Developed by "BELLI"`). Third-party notices listed in [`THIRD_PARTY_LICENSES.md`](THIRD_PARTY_LICENSES.md).
