# Liquid Glass Design System & Platform Architecture (`GLASS.md`)

## 1. Visual Layer Stack (Bottom to Top)

BNotch renders a 6-layer liquid glass surface (`src/glass/GlassSurface.tsx`) inside a fixed `720x320` transparent native window:

1. **Backdrop:**
   - **Idle state (`idle`):** Pure `#000000` (`--bnotch-idle-bg`) so the pill blends seamlessly into a physical MacBook camera notch. Native glass backends are explicitly hidden/disabled (`set_glass_region({ enabled: false })`).
   - **Peek & Expanded states:** Tier-appropriate native glass behind the webview (Tier A / Tier B) or translucent fallback (Tier C).
2. **Refraction:** Optional SVG `<filter id="bnotch-liquid-refraction">` (`feTurbulence` + `feGaussianBlur` + `feDisplacementMap`, `src/glass/SvgRefraction.tsx`) active on Tier B (Chromium-based WebView2) and previewable in `/glass-lab`.
3. **Frost & Tint:** CSS `rgba` tint (`tokens.tintColor`, `tokens.tintOpacity`) paired with `backdrop-filter: blur(...) saturate(...)` on Tier C, and attenuated tint without double-blurring when native Tier A or Tier B sits behind the webview.
4. **Inner Shadow:** Subtle top inner rim highlight and bottom depth shading inside the clipped geometry.
5. **Specular Rim Highlight:** Pointer-following radial gradient (`MotionValue` coordinates `ptrX`, `ptrY`) masked exclusively to a 1.5 px rim ring via pure CSS `clip-path: path(evenodd, ...)` (`src/glass/clipPaths.ts`), avoiding layout reflows.
6. **Content:** Cross-faded compact slots (`CompactSlotView.tsx`) or 6-column expanded widgets (`ExpandedWidgetGrid.tsx`).

---

## 2. Tier Matrix (`glass_capabilities()`)

| Tier | Platform | Native Implementation | `native` | Notes & Limitations |
| --- | --- | --- | --- | --- |
| **Tier A** | **macOS 26+** | Thin `objc2` wrapper around `NSGlassEffectView` in `src-tauri/src/platform/macos.rs` | `true` | Dynamically inserted below `WKWebView` inside `WryWebViewParent`, hidden when `idle`, sized & corner-radius matched (`setFrame`, `setCornerRadius:`, `setTintColor:`) only during `peek`/`expanded`. |
| **Tier B** | **Windows 11** (`build >= 22000`) | Tauri `EffectsBuilder::new().effect(Effect::Acrylic)` + `SetWindowRgn` in `src-tauri/src/platform/windows.rs`, plus Chromium WebView2 `feDisplacementMap` | `true` | Toggling `Effect::Acrylic` or `SetWindowRgn` re-applies `WS_EX_TOOLWINDOW \| WS_EX_NOACTIVATE`. See §4 for `SetWindowRgn` vs `DWMWA_SYSTEMBACKDROP_TYPE` real-hardware verification. |
| **Tier C** | **macOS 14–25, Windows 10, or Reduce Transparency ON** | CSS translucent/opaque fill (`backdrop-filter` or solid opaque fill when Reduce Transparency is active) | `false` | Always honors `Reduce Transparency` (`NSWorkspace` / `EnableTransparency`), `Increase Contrast`, and `Reduce Motion`. |

---

## 3. macOS 26+ Private-API & Distribution Risk (No Mac App Store)

1. **`tauri.conf.json` (`macOSPrivateApi: true` / `macos-private-api` feature):**
   - Required by Tauri/`wry` for transparent `WKWebView` compositing (`drawsBackground` private KVC key in `wry/src/wkwebview/mod.rs`) and non-standard transparent window layers.
   - **App Store Impact:** Apple's App Review static analyzer flags private WebKit/AppKit selectors and rejects Mac App Store submissions. BNotch targets direct open-source distribution (DMG / GitHub Releases / Homebrew) and **will not be submitted to the Mac App Store**.
2. **`NSGlassEffectView` Runtime Safety:**
   - Although `NSGlassEffectView` became public in macOS 26 (Tahoe), selector signatures across macOS 26/27 point releases can evolve; `macos.rs` guards class lookup (`AnyClass::get(c"NSGlassEffectView")`), OS version (`majorVersion >= 26`), and selector availability (`respondsToSelector:`) before invoking `setCornerRadius:` or `setTintColor:`.

---

## 4. Windows 11 Tier B (`Effect::Acrylic` + SVG `feDisplacementMap`)

- **WebView2 `feDisplacementMap` Refraction:**
  - WebView2 runs on Chromium/Edge Blink, which supports `backdrop-filter: url(#filter)` and SVG `<feDisplacementMap>` filters natively (`SvgRefraction.tsx`).
  - Kept strictly disabled when `idle` or `Reduce Transparency` is on, and bounded to the `720x320` island panel area to avoid full-screen GPU filter paint costs.
  - **Verification status:** Real Windows 11 WebView2 GPU paint behavior and visual quality **need human verification** (`MANUAL_TEST_2.md`).
- **DWM Acrylic + Fixed `720x320` Window Region:**
  - Tauri's `Effect::Acrylic` applies `DWMWA_SYSTEMBACKDROP_TYPE = DWMSBT_TRANSIENTWINDOW` on Windows 11 builds (`22621+`) and `SetWindowCompositionAttribute` on earlier builds.
  - Because BNotch's native window stays a fixed `720x320` px, `windows.rs` pairs `Effect::Acrylic` with `SetWindowRgn(CreateRoundRectRgn(...))` when peeking/expanded so blur stays clipped to the island bounds, and clears both (`set_effects(None)` + `SetWindowRgn(NULL)`) in `idle`.
  - **Known caveat:** Some Windows 11 DWM builds strip `DWMWA_SYSTEMBACKDROP_TYPE` when `SetWindowRgn` is active. Real-hardware verification on Windows 11 (`MANUAL_TEST_2.md`) is required to confirm whether `SetWindowRgn` clips cleanly or if `SetWindowCompositionAttribute` / Tier C fallback is preferable.

---

## 5. Accessibility Mapping

| Preference | macOS Signal | Windows Signal | CSS / Browser Signal | BNotch Behavior |
| --- | --- | --- | --- | --- |
| **Reduce Transparency** | `NSWorkspace.accessibilityDisplayShouldReduceTransparency` + `NSWorkspaceAccessibilityDisplayOptionsDidChangeNotification` | `HKCU\...\Personalize\EnableTransparency == 0` + `WM_SETTINGCHANGE` | `@media (prefers-reduced-transparency: reduce)` | Forces Tier C solid opaque fill, disables `NSGlassEffectView`, Windows `Acrylic`, and SVG `feDisplacementMap`. |
| **Increase Contrast** | `NSWorkspace.accessibilityDisplayShouldIncreaseContrast` | `SPI_GETHIGHCONTRAST` (`HCF_HIGHCONTRASTON`) | `@media (prefers-contrast: more)` | Boosts rim highlight opacity to `0.92` and strengthens chip/widget border contrast. |
| **Reduce Motion** | `NSWorkspace.accessibilityDisplayShouldReduceMotion` | `SPI_GETCLIENTAREAANIMATION == FALSE` | `@media (prefers-reduced-motion: reduce)` | Sets `<MotionConfig reducedMotion="always">`, bypasses spring overshoot, disables content blur, uses simple opacity fades. |
