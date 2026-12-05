# BNotch Platform Services Architecture (`PLATFORM.md`)

Prompt 3 introduces live OS telemetry behind six strict OS-isolated traits in [src-tauri/src/platform/mod.rs](../src-tauri/src/platform/mod.rs), with macOS ([macos.rs](../src-tauri/src/platform/macos.rs)), Windows ([windows.rs](../src-tauri/src/platform/windows.rs)), and deterministic Mock ([mock.rs](../src-tauri/src/platform/mock.rs)) implementations.

---

## 1. Platform Provider Traits

| Trait | macOS Implementation | Windows Implementation | Mock Driver | Distribution / Stretch Notes |
|---|---|---|---|---|
| `MediaProvider` | `mediaremote-adapter` (`/usr/bin/perl` sidecar + `MediaRemoteAdapter.framework`) with Music/Spotify AppleScript fallback | WinRT `GlobalSystemMediaTransportControlsSessionManager` (GSMTC events + thumbnail extraction) | In-memory 3-track deck with SVG artwork & palette | macOS route uses private `MediaRemote` SPI (**no Mac App Store**) |
| `CalendarProvider` | `objc2-event-kit` (`EKEventStore`) merged with user ICS URLs | Pure-Rust RFC 5545 ICS subscription parser ([ics.rs](../src-tauri/src/ics.rs)) | In-memory calendar + synthetic `starts_soon` / ICS feeds | Google/Outlook OAuth is a future stretch goal |
| `PowerProvider` | IOKit `IOPSCopyPowerSourcesInfo` + `CFRelease` | Win32 `GetSystemPowerStatus` + power broadcast wake | Toggleable AC/battery % | Always local; no permission required |
| `NotificationProvider` | Returns `Unsupported` (UI hides widget & onboarding row) | WinRT `UserNotificationListener` behind Cargo feature `notifications` | Disabled on macOS simulation; toggleable Win11 mode | Windows-only |
| `SystemProvider` | `NSWorkspace` frontmost app + presentation options fullscreen check | `EnumDisplayMonitors` + foreground fullscreen rect check | Configurable fullscreen/frontmost state | Event-driven wake hooks (`<= 1s` checks, bounded timeouts) |
| `HudProvider` | Accessibility-gated stub (`AXIsProcessTrusted`) | Returns `Unsupported` | Stub volume/brightness state | **Stretch goal** (non-blocking opt-in stub) |

---

## 2. `mediaremote-adapter` Licensing & Distribution Caveat

- **Why an adapter is needed:** Starting in **macOS 15.4**, Apple restricts direct access to the private `MediaRemote.framework` for un-entitled third-party binaries.
- **Approach:** BNotch integrates pinned release **`ungive/mediaremote-adapter` `v0.8.0`** (licensed under **BSD-3-Clause**). Because Apple grants internal entitlement to system binaries, invoking `/usr/bin/perl` loads `MediaRemoteAdapter.framework` and streams JSON over stdout to BNotch's Rust reader thread.
- **Distribution impact:** Because `mediaremote-adapter` relies on Apple's private `MediaRemote` symbols, macOS builds that bundle it **cannot be distributed on the Mac App Store** and are distributed outside the store (GitHub Releases / notarized DMG or ZIP).
- **Local & CI setup:** Run [scripts/setup-mediaremote-adapter.sh](../scripts/setup-mediaremote-adapter.sh) before packaging (`cargo` builds without failing if omitted, automatically falling back to AppleScript queries for Music and Spotify). The script builds `MediaRemoteAdapter.framework` using `cmake` when installed or falls back to `/usr/bin/clang` + ad-hoc `codesign` when CMake is absent. Binary build artifacts under `src-tauri/resources/mediaremote-adapter/` are gitignored and fetched from GitHub tag `v0.8.0` on demand.

---

## 3. Artwork Color Extraction (`artwork.rs`)

- Artwork bytes (Base64 from `mediaremote-adapter` or `IRandomAccessStreamWithContentType` from WinRT GSMTC) are decoded in Rust using the `image` crate (`png` + `jpeg` codecs only).
- Images are downsampled to a fixed `24 x 24` sample grid and quantized with an 8-bucket **median-cut** algorithm to compute:
  - `dominant_color` (`#RRGGBB`)
  - `accent_color` (`#RRGGBB`, highest saturation/contrast bucket relative to dominant)
- Results are cached in a 64-entry FIFO/LRU `ArtworkPaletteCache` keyed by `track_id` so repeated frames for the same song perform zero image decoding.

---

## 4. Typed Event Bus, `ts-rs`, and Backoff

- **Single channel:** Rust pushes all provider updates on **`"bnotch://provider-event"`** with payload `ProviderEnvelope { event, seq, timestamp_ms, mode }`.
- **Shared types:** [src-tauri/src/provider_types.rs](../src-tauri/src/provider_types.rs) uses `#[derive(TS)]` and runs `export_typescript_types_to_src` inside `cargo test` to regenerate [src/types/generated.ts](../src/types/generated.ts).
- **`useProvider(name)` hook:** Maintains a single shared subscription per app lifecycle, refreshes snapshots via `get_provider_snapshot`, and automatically retries failed IPC calls using capped exponential backoff (`500 ms * 2^attempt`, max `30_000 ms`) while surfacing typed `Unavailable { reason, fix_hint, permission }` UI banners.

---

## 5. Privacy, Permissions & Zero-Telemetry Guarantee

- **Opt-in only:** Optional permission-gated providers (`calendar`, `notifications`, `hud`) start `"disabled"` in `settings.json` and **never** invoke OS permission prompts (`EKEventStore.requestFullAccessToEvents`, `UserNotificationListener.RequestAccessAsync`, or `AXIsProcessTrustedWithOptions`) until the user explicitly enables the feature in the Onboarding or Widget panel.
- **No unwanted network calls:** BNotch sends zero analytics or telemetry. Network access in Rust (`reqwest` via `native-tls` + `system-proxy`, `5 s` timeout) occurs **only** when fetching user-added ICS calendar URLs.
- **Polling & timeout safety:** No polling loop sleeps `< 500 ms`, every OS command/fetch has a bounded timeout, and all native calls run on dedicated async tasks/threads without blocking the main UI thread.
