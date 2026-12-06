import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  BUILTIN_PIPELINES,
  SETTINGS_SCHEMA_VERSION,
  createDefaultSettingsV2,
  exportSettingsJson,
  migrateSettings,
  parseAndMigrateImportedJson,
} from "../store/settingsSchema";
import { useSettingsStore } from "../store/settingsStore";

describe("Settings schema versioning, migration & backup", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    localStorage.clear();
  });

  it("migrates legacy v1 keys into v2 defaults without losing choices", () => {
    const legacyBlob = {
      display: "active",
      enabled_providers: {
        media: true,
        calendar: true,
        power: false,
      },
      gestures: {
        invertVertical: true,
      },
    };

    const migrated = migrateSettings(legacyBlob);
    expect(migrated.schemaVersion).toBe(SETTINGS_SCHEMA_VERSION);
    expect(migrated.general.display).toBe("active");
    expect(migrated.activities.calendar).toBe(true);
    expect(migrated.activities.power).toBe(false);
    expect(migrated.gestures.invertVertical).toBe(true);
    expect(migrated.files.pipelines).toHaveLength(BUILTIN_PIPELINES.length);
  });

  it("clamps out-of-range numeric settings safely on migration", () => {
    const migrated = migrateSettings({
      media: { albumCornerRadiusPx: 999, visualizerStyle: "waves" },
      calendar: { daysBehind: -5, daysAhead: 99 },
    });

    expect(migrated.media.albumCornerRadiusPx).toBe(22);
    expect(migrated.media.visualizerStyle).toBe("waves");
    expect(migrated.calendar.daysBehind).toBe(0);
    expect(migrated.calendar.daysAhead).toBe(30);
  });

  it("validates imported JSON and rejects invalid/unsupported payloads", () => {
    const badSyntax = parseAndMigrateImportedJson("{not valid json");
    expect(badSyntax.ok).toBe(false);

    const unrelated = parseAndMigrateImportedJson(JSON.stringify({ hello: "world" }));
    expect(unrelated.ok).toBe(false);

    const future = parseAndMigrateImportedJson(JSON.stringify({ schemaVersion: 99 }));
    expect(future.ok).toBe(false);

    const defaults = createDefaultSettingsV2();
    defaults.general.toggleShortcut = "Alt+Space";
    const exported = exportSettingsJson(defaults);
    const parsed = parseAndMigrateImportedJson(exported);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.settings.general.toggleShortcut).toBe("Alt+Space");
    }
  });

  it("supports store update, exportJson, importJson, and resetAll", async () => {
    const store = useSettingsStore.getState();
    await store.resetAll();

    await store.updateSettings((curr) => ({
      ...curr,
      general: { ...curr.general, display: "all" },
      media: { ...curr.media, visualizerStyle: "pulse", effectColorMode: "white" },
    }));

    const exported = useSettingsStore.getState().exportJson();
    await useSettingsStore.getState().resetAll();
    expect(useSettingsStore.getState().settings.general.display).toBe("primary");

    const imported = await useSettingsStore.getState().importJson(exported);
    expect(imported.ok).toBe(true);
    expect(useSettingsStore.getState().settings.general.display).toBe("all");
    expect(useSettingsStore.getState().settings.media.visualizerStyle).toBe("pulse");
    expect(useSettingsStore.getState().settings.media.effectColorMode).toBe("white");
  });
});
