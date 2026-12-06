# Issue Draft: Windows 11 DWM Acrylic + Rounded Clip Verification (P2)

- **Area:** Liquid Glass / Windows (`AUD-14`)
- **Labels:** `windows`, `glass`, `needs-hardware-qa`

## Summary
Some Windows 11 builds (`22621+` vs `26100+`) strip `DWMSBT_TRANSIENTWINDOW` (`Effect::Acrylic`) when a Win32 `SetWindowRgn` GDI region is applied over the HWND. Test `MANUAL_TEST_2.md` across target Windows 11 builds and evaluate DirectComposition visual clip or `SetWindowCompositionAttribute` fallback if needed.
