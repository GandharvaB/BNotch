# Manual Verification Checklist — Prompt 3 (Platform Services)

Run these checks on a **real macOS machine** (notably macOS 15.4+ for `mediaremote-adapter`) and a **real Windows 11 PC**. Hardware-dependent OS frameworks (`EventKit`, `UserNotificationListener`, Windows GSMTC, macOS Accessibility HUD) and live Chrome DevTools inspection cannot run inside headless CI.

---

## A. macOS Hardware Checklist

### 1. Now Playing (`mediaremote-adapter` + AppleScript Fallback)
- [ ] Run `./scripts/setup-mediaremote-adapter.sh` and confirm `MediaRemoteAdapter.framework` builds and ad-hoc signs cleanly.
- [ ] Play a track or video in **Music**, **Spotify**, or **Google Chrome** while running `pnpm tauri dev`:
  - [ ] Verify the island transitions from `idle` -> `compact("live-media")` showing artwork thumbnail + title + artist/source.
  - [ ] Expand the island and confirm extracted `--media-dominant` / `--media-accent` card tinting and album art render cleanly.
  - [ ] Test **Play/Pause**, **Next**, **Previous**, horizontal trackpad swipe while hovering, and scrubbing the position slider.
- [ ] Temporarily move `MediaRemoteAdapter.framework` aside and play Music/Spotify -> confirm automatic AppleScript fallback still populates track title/artist/controls without crashing.

### 2. Calendar (`EventKit` Opt-in + ICS)
- [ ] Launch fresh (`onboarding_completed = false`) and expand the island:
  - [ ] Verify **no** macOS Calendar permission popup appeared before opting in.
  - [ ] Verify **Windows Notifications** does **not** appear anywhere (hidden when `Unsupported`).
- [ ] Open **Permissions** -> enable Calendar and click **Grant**:
  - [ ] Confirm macOS Calendar permission dialog prompts once; grant access and verify today's macOS Calendars/events appear.
- [ ] Test denying permission: verify `ProviderUnavailableBanner` renders a clear reason + **Open OS Settings** button that opens `Privacy & Security > Calendars`.
- [ ] Click `+ ICS` in the Calendar widget, focus the `<input>` (confirm `Typing Lock` keeps the island open while typing), and subscribe to an HTTPS `.ics` URL.

### 3. Power (`IOKit`) & HUD Stub
- [ ] Verify **Battery %** badge appears in the expanded bar.
- [ ] Unplug and re-plug MagSafe/USB-C charger: verify `"live-power"` compact cue (`Power Connected`) triggers briefly and updates to `Charging XX%`.
- [ ] Enable Accessibility HUD in **Permissions**: confirm OS prompt opens only after opt-in and clicking **Settings** opens `Privacy & Security > Accessibility`.

---

## B. Windows 11 Hardware Checklist

### 1. Now Playing (WinRT GSMTC)
- [ ] Run `pnpm tauri dev` on Windows 11 while playing Spotify / Edge / Media Player:
  - [ ] Verify `GlobalSystemMediaTransportControlsSessionManager` updates title, artist, album, thumbnail artwork, and palette colors within ~1 second.
  - [ ] Verify Play/Pause, Next, Previous, and Seek commands control the active Windows media session.

### 2. Windows Notifications (`UserNotificationListener`)
- [ ] Confirm Notifications widget appears **disabled** initially (`onboarding` shows opt-in toggle, zero upfront prompt).
- [ ] Enable & grant notification access; verify `ProviderUnavailableBanner` provides working `ms-settings:privacy-notifications` deep link if denied.
- [ ] Send a test Windows toast notification and verify it appears inside the expanded Notifications widget.

### 3. Calendar (ICS) & Power (`GetSystemPowerStatus`)
- [ ] Add a valid `https://.../*.ics` calendar URL in the Calendar widget and verify recurring/upcoming events normalize cleanly (`Soon` / `LIVE`).
- [ ] Plug/unplug AC adapter on a Windows laptop -> confirm battery % and charging state update cleanly.

---

## C. Browser Dev Mock Driver Verification (`needs human verification`)
- [ ] Run `pnpm dev` and open `http://localhost:5173/glass-lab`.
- [ ] In **Mock Provider Driver**, test **Play Media**, **Next Track**, **Event Starting Soon**, **Plug AC**, and **Simulate Win11** (toggling Notifications visibility dynamically).
