# Issue Draft: Google & Outlook OAuth Calendar Providers (P2)

- **Area:** Calendar Provider (`AUD-12`)
- **Labels:** `enhancement`, `calendar`, `windows`, `v0.2`

## Summary
On macOS, `EventKit` reads Apple, Google, and Exchange calendars configured in System Settings automatically. On Windows, BNotch currently supports universal RFC 5545 ICS subscription feeds (`ics.rs`). Adding direct PKCE OAuth flows for Google Calendar API and Microsoft Graph will enable full read access on Windows without manually copying private ICS links.

## Constraints
- Loopback PKCE redirect with tokens stored exclusively in OS keychain (`SecKeychain` / Windows Credential Manager).
- Zero BNotch proxy servers — direct client-to-provider HTTPS requests only.
