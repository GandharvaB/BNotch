# Privacy Policy

BNotch (**Developed by "BELLI"**) is a **100% local, privacy-first desktop utility**.

## Zero Telemetry

- BNotch collects **no analytics, no usage tracking, no telemetry, and no remote crash reports**.
- Pressing **Copy Diagnostics** in **Settings → About** builds a redacted text report on your machine (`<HOME>` paths stripped) and copies it only to your clipboard. BNotch never sends diagnostics over the network.

## Local Storage

BNotch stores all configuration and widget data locally inside the OS application data directory (`settings.json`, `settings.v2.json`, backup `.bak` files, optional copied Files Tray items, and rotating logs in `logs/bnotch.log` capped at `512 KB` × 3 archives):
- Quick Notes & To-dos stay exclusively on disk in local settings storage.
- Files Tray stores file path references by default; copying a file into the tray sandbox is strictly opt-in.

## Optional Network & OS Permissions

- **Signed Update Checks:** When enabled or triggered manually via **Settings → About → Check for Updates**, BNotch queries GitHub Releases (`latest.json`) over HTTPS and verifies signatures locally against the embedded public key.
- **ICS Calendar Feeds:** If you explicitly add `.ics` subscription URLs, BNotch fetches those feeds directly from the HTTPS/HTTP host you configured (loopback, `localhost`, link-local, and RFC1918 private hosts are rejected).
- **OS Permissions (All Opt-In):**
  - *Calendar (`EventKit` on macOS):* Requested only when you toggle the Calendar provider on.
  - *Webcam Mirror (`Camera`):* Never accessed unless you explicitly enable the Mirror widget and click to grant access; camera frames stay live in-memory inside the Mirror widget preview and are never saved or uploaded.
  - *Notifications / Accessibility:* Reserved stubs (`HUD` / macOS notification access); never forced on startup.
