# Prompt 3 Handoff — BNotch

**Milestone:** Prompt 3 of 5 (Platform Services: Media, Calendar, Power, Windows Notifications, System Events, Accessibility HUD Stub, Typed Event Bus & Onboarding)

---

## 1. What Exists

### Rust / Tauri v2 Platform Traits & Providers (`src-tauri/`)
- [src-tauri/Cargo.toml](src-tauri/Cargo.toml): Added approved crates (`ts-rs`, `tokio`, `reqwest` with `native-tls` + `system-proxy`, `chrono`, `base64`, `image` `png`/`jpeg`, `objc2-event-kit`, `core-foundation`, and WinRT/Power `windows` features) plus default Cargo feature `notifications`.
- [src-tauri/Info.plist](src-tauri/Info.plist): Declared `NSCalendarsFullAccessUsageDescription` and `NSCalendarsUsageDescription` for macOS EventKit.
- [src-tauri/tauri.conf.json](src-tauri/tauri.conf.json) & [scripts/setup-mediaremote-adapter.sh](scripts/setup-mediaremote-adapter.sh): Bundled resource support for `src-tauri/resources/mediaremote-adapter/` pinned to `ungive/mediaremote-adapter` `v0.8.0` (BSD-3-Clause), compiling via `cmake` when present or universal `/usr/bin/clang` + ad-hoc `codesign` locally.
- [src-tauri/src/provider_types.rs](src-tauri/src/provider_types.rs) & [src/types/generated.ts](src/types/generated.ts): Shared Rust types exported to TypeScript via `ts-rs` (`ProviderName`, `ProviderState<T>`, `ProviderEnvelope`, `MediaSnapshot`, `CalendarSnapshot`, `PowerSnapshot`, `NotificationSnapshot`, `SystemSnapshot`, `HudSnapshot`, `PermissionDescriptor`, `MockDriverAction`).
- [src-tauri/src/artwork.rs](src-tauri/src/artwork.rs): Pure-Rust PNG/JPEG decode, `24x24` downsample, 8-bucket median-cut `dominant_color` & `accent_color` extraction, and 64-entry `ArtworkPaletteCache` keyed by `track_id`.
- [src-tauri/src/ics.rs](src-tauri/src/ics.rs): Pure-Rust RFC 5545 ICS line unfolding, `VEVENT` parser, ISO duration, daily/weekly `RRULE` expansion, and bounded `5 s` HTTP/HTTPS feed fetching.
- [src-tauri/src/platform/mod.rs](src-tauri/src/platform/mod.rs): Six OS-isolated provider traits (`MediaProvider`, `CalendarProvider`, `PowerProvider`, `NotificationProvider`, `SystemProvider`, `HudProvider`) behind `PlatformProviders`.
- [src-tauri/src/platform/macos.rs](src-tauri/src/platform/macos.rs):
  - `MacosMediaProvider`: Streams/queries `/usr/bin/perl` + `MediaRemoteAdapter.framework` (verified returning live Now Playing JSON from Chrome), with automatic Music/Spotify AppleScript fallback.
  - `MacosCalendarProvider`: `objc2-event-kit` `EKEventStore` normalized with user-added ICS feeds.
  - `MacosPowerProvider`: IOKit `IOPSCopyPowerSourcesInfo` + `CFRelease`.
  - `MacosNotificationProvider`: Returns `Unsupported`.
  - `MacosSystemProvider`: `NSWorkspace` frontmost app + presentation-options fullscreen check.
  - `MacosHudProvider`: Accessibility-gated (`AXIsProcessTrusted`) stretch-goal stub.
- [src-tauri/src/platform/windows.rs](src-tauri/src/platform/windows.rs):
  - `WindowsMediaProvider`: WinRT GSMTC (`GlobalSystemMediaTransportControlsSessionManager`) event subscriptions, controls, and thumbnail artwork extraction.
  - `WindowsCalendarProvider`: ICS subscription feeds (Google/Outlook OAuth noted as future stretch goal).
  - `WindowsPowerProvider`: `GetSystemPowerStatus`.
  - `WindowsNotificationProvider` (under `#[cfg(feature = "notifications")]`): WinRT `UserNotificationListener` with permission gating and `ms-settings:` deep links.
  - `WindowsSystemProvider`: `EnumDisplayMonitors` & foreground fullscreen check.
- [src-tauri/src/platform/mock.rs](src-tauri/src/platform/mock.rs): Deterministic mock bundle (`MockProviderBundle`) for Rust tests and runtime `ProviderMode::Mock`.
- [src-tauri/src/providers/mod.rs](src-tauri/src/providers/mod.rs), [src-tauri/src/permissions.rs](src-tauri/src/permissions.rs), [src-tauri/src/settings.rs](src-tauri/src/settings.rs), [src-tauri/src/lib.rs](src-tauri/src/lib.rs): Single typed `"bnotch://provider-event"` bus, opt-in persistence, ICS URL storage, and 13 new Tauri IPC commands.

### Frontend Provider Layer, Onboarding & Live Widgets (`src/`)
- [src/providers/mockDriver.ts](src/providers/mockDriver.ts): Browser/Vitest deterministic mock controller mirroring `MockDriverAction` and supporting OS capability simulation.
- [src/providers/providerStore.ts](src/providers/providerStore.ts) & [src/providers/useProvider.ts](src/providers/useProvider.ts): Zustand provider store + `useProvider(name)` hook with capped exponential backoff (`500 ms`..`30_000 ms`) and typed `Unavailable { reason, fix_hint, permission }` surfacing.
- [src/providers/providerEngineBridge.ts](src/providers/providerEngineBridge.ts): Bridges live Media, Upcoming Calendar (`is_live` / `starts_soon`), Power AC plug-in cues, and horizontal swipe navigation (`swipeLeft`/`swipeRight` -> media `next`/`previous`) into the Prompt 2 engine.
- [src/components/MediaActivity.tsx](src/components/MediaActivity.tsx), [src/components/CalendarActivity.tsx](src/components/CalendarActivity.tsx), [src/components/PowerBadge.tsx](src/components/PowerBadge.tsx), [src/components/NotificationsCard.tsx](src/components/NotificationsCard.tsx), [src/components/OnboardingPanel.tsx](src/components/OnboardingPanel.tsx), [src/components/ProviderUnavailableBanner.tsx](src/components/ProviderUnavailableBanner.tsx): Adaptive compact/peek/expanded components, `typingLock`-protected ICS input, strict hiding of `NotificationsCard` when `Unsupported`, and opt-in onboarding panel.
- [src/glass/GlassLab.tsx](src/glass/GlassLab.tsx): Dev-only **Mock Provider Driver** sidebar controls for browser testing.

---

## 2. Key Decisions & Documentation

1. **`mediaremote-adapter` (`v0.8.0`, BSD-3-Clause) + AppleScript fallback:** Documented in [docs/PLATFORM.md](docs/PLATFORM.md), including the non-Mac App Store private-framework caveat, `/usr/bin/clang` local build support when `cmake` is absent, and automatic Music/Spotify fallback.
2. **Native TLS in `reqwest`:** Selected `native-tls` + `system-proxy` (instead of `rustls` / `aws-lc-rs`) so neither macOS nor Windows CI requires CMake/NASM just for ICS feed HTTPS requests.
3. **Consent-first permission gating:** Optional permission-gated providers start `"disabled"` in `settings.json` and only invoke OS authorization requests after explicit user opt-in.

---

## 3. Verification Status & Known Issues

### Passed Locally
- `pnpm lint` — **passed** (`eslint .`, 0 errors/warnings)
- `pnpm typecheck` — **passed** (`tsc --noEmit`)
- `pnpm test` — **passed** (**7 test files, 24 tests**: includes `providers.test.tsx` (4 tests) and `engineIntegration.test.tsx` (2 tests))
- `pnpm build` — **passed** (`dist/index.html` `0.45 kB` / `0.29 kB` gzip, `dist/assets/index-*.css` `11.05 kB` / `2.60 kB` gzip, `dist/assets/index-*.js` `427.12 kB` / `132.61 kB` gzip)
- `cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings` — **passed** (0 warnings)
- `cargo test --manifest-path src-tauri/Cargo.toml` — **passed** (**23 unit tests passed** in `bnotch_lib`)
- `./scripts/setup-mediaremote-adapter.sh` + `/usr/bin/perl .../mediaremote-adapter.pl .../MediaRemoteAdapter.framework get --now` — **passed** (built & ad-hoc signed `v0.8.0` framework locally with `/usr/bin/clang` and verified JSON output from running Chrome media session)

### `needs human verification`
1. **Live Browser `/glass-lab` Mock Driver check (`needs human verification`):** Chrome DevTools MCP failed to connect (`ENOENT` on `DevToolsActivePort` because remote debugging was not active in Chrome). Full mock-driven React + Engine DOM behavior (`idle <-> compact("live-media")`, `compact("live-calendar")` on soon events, horizontal swipe track advance, artwork & palette tinting, onboarding opt-in, Windows/macOS notification visibility toggle) was verified via automated Vitest integration tests (`engineIntegration.test.tsx`, `providers.test.tsx`), while live visual Chrome inspection needs manual verification via [docs/MANUAL_TEST_3.md](docs/MANUAL_TEST_3.md).
2. **Windows 11 compilation & WinRT hardware behavior (`needs human verification`):** `src-tauri/src/platform/windows.rs` was written against `windows 0.58` WinRT/Win32 APIs but has not yet been compiled or run on a Windows 11 host (`cargo check` on Windows and real GSMTC / `UserNotificationListener` / `GetSystemPowerStatus` checks await `windows-latest` CI or a Windows 11 machine).
3. **macOS `EventKit` GUI permission dialog, IOKit AC plug-in events & Accessibility HUD (`needs human verification`):** Require interactive macOS GUI runtime testing via `pnpm tauri dev` and [docs/MANUAL_TEST_3.md](docs/MANUAL_TEST_3.md).

---

## 4. Exact Verification Commands

```bash
./scripts/check-all.sh
```
