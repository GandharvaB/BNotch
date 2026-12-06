# Issue Draft: Live Audio Spectrum FFT Visualizer (P2)

- **Area:** Media Activity (`AUD-11`)
- **Labels:** `enhancement`, `media`, `v0.2`

## Summary
Currently, `MediaVisualizer` (`bars`, `waves`, `pulse`) animates cleanly with CSS keyframes driven by playback state (`is_playing`) and extracted artwork colors (`dominant_color` / `accent_color`) at near-zero CPU cost. Users who want true beat-reactive bars expect an optional system audio loopback FFT stream.

## Proposed Approach
- **macOS:** ScreenCaptureKit / CoreAudio process tap behind explicit Audio Capture permission (disabled by default).
- **Windows:** WASAPI loopback capture on the default render endpoint (`IAudioCaptureClient`), computing a lightweight 8-band DFT on a background thread capped at `<= 24 Hz` only while `compact`/`expanded` is visible.

## Acceptance Criteria
- Must stay off by default and honor the `< 1%` idle CPU budget when paused or collapsed.
- Graceful fallback to the existing CSS animation if permission is declined.
