# Issue Draft: Community Translations on i18next Scaffold (P3)

- **Area:** Localization (`AUD-15`)
- **Labels:** `i18n`, `good-first-issue`, `v0.2`

## Summary
Prompt 4 introduced `i18next` + `react-i18next` with English (`src/i18n/en.json`). Next steps:
1. Extract any remaining string literals into `en.json` keys cleanly.
2. Accept community locale files (`fr.json`, `de.json`, `ja.json`, `es.json`, `zh-CN.json`) and wire the language switcher in Settings > General.
3. Mirror tray menu strings cleanly from Rust/frontend locale state.
