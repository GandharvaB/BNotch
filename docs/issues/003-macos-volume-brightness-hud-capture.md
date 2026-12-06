# Issue Draft: macOS Accessibility Volume & Brightness HUD Replacement (P2)

- **Area:** Platform Services / macOS (`AUD-13`)
- **Labels:** `enhancement`, `macos`, `accessibility`, `v0.2`

## Summary
`MacosHudProvider` checks `AXIsProcessTrusted()` behind explicit user opt-in and exposes a stub `HudSnapshot`. Completing this stretch goal requires a low-overhead event tap for `NX_SYSDEFINED` media-key events (`NX_KEYTYPE_SOUND_UP/DOWN/MUTE` and `NX_KEYTYPE_BRIGHTNESS_UP/DOWN`) paired with suppression of the native macOS bezel.

## Open Risks
- Needs careful testing across macOS 15/26 SIP/Input Monitoring restrictions and graceful release of media keys if BNotch exits unexpectedly.
