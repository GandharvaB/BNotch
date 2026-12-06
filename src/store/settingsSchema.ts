import type { EngineConfig } from "../engine/stateMachine";
import { DEFAULT_ENGINE_CONFIG } from "../engine/stateMachine";
import { DEFAULT_GESTURE_CONFIG, type GestureConfig } from "../engine/gestures";
import { DARK_GLASS_TOKENS, LIGHT_GLASS_TOKENS, type GlassTokens } from "../glass/tokens";
import type { PipelineDefinition } from "../types/generated";
import type { DisplayMode } from "../types/island";

export const SETTINGS_SCHEMA_VERSION = 2 as const;

export type EffectColorMode = "colorful" | "white";
export type VisualizerStyle = "bars" | "waves" | "pulse";
export type DropBehaviorMode = "reference" | "copy";

export interface GeneralSettings {
  display: DisplayMode;
  launchAtLogin: boolean;
  toggleShortcut: string;
  language: "en";
}

export interface MediaSettings {
  albumCornerRadiusPx: number;
  songChangeFlash: boolean;
  effectColorMode: EffectColorMode;
  visualizerStyle: VisualizerStyle;
}

export interface CalendarSettings {
  calendarFilterIds: string[];
  daysBehind: number;
  daysAhead: number;
  showAllDayEvents: boolean;
  showMultiDayEvents: boolean;
}

export interface FilesSettings {
  defaultDropMode: DropBehaviorMode;
  pipelines: PipelineDefinition[];
}

export interface ActivitiesSettings {
  media: boolean;
  calendar: boolean;
  power: boolean;
  timer: boolean;
  hud: boolean;
  notifications: boolean;
}

export interface BNotchSettingsV2 {
  schemaVersion: typeof SETTINGS_SCHEMA_VERSION;
  general: GeneralSettings;
  gestures: GestureConfig & EngineConfig;
  media: MediaSettings;
  calendar: CalendarSettings;
  files: FilesSettings;
  glass: GlassTokens;
  activities: ActivitiesSettings;
  widgets: {
    notesMode: "plain" | "markdown";
  };
}

export const BUILTIN_PIPELINES: PipelineDefinition[] = [
  {
    id: "builtin-zip",
    name: "Archive to ZIP",
    description: "Bundle dropped files safely into a timestamped ZIP archive.",
    enabled: true,
    built_in: true,
    steps: [
      {
        kind: "zip_archive",
        archive_name: "bnotch-archive-{date}.zip",
        destination: null,
      },
    ],
  },
  {
    id: "builtin-date-rename",
    name: "Date Prefix Rename",
    description: "Prefix each file basename with YYYY-MM-DD safely in place.",
    enabled: true,
    built_in: true,
    steps: [
      {
        kind: "rename_pattern",
        pattern: "{date}_{name}.{ext}",
      },
    ],
  },
  {
    id: "builtin-copy-zip",
    name: "Stage Copy + ZIP",
    description: "Copy dropped files into a folder and compress an archive alongside.",
    enabled: true,
    built_in: true,
    steps: [
      {
        kind: "zip_archive",
        archive_name: "bnotch-package-{date}.zip",
        destination: null,
      },
    ],
  },
];

export function createDefaultSettingsV2(): BNotchSettingsV2 {
  return {
    schemaVersion: SETTINGS_SCHEMA_VERSION,
    general: {
      display: "primary",
      launchAtLogin: false,
      toggleShortcut: "CommandOrControl+Shift+B",
      language: "en",
    },
    gestures: {
      ...DEFAULT_GESTURE_CONFIG,
      ...DEFAULT_ENGINE_CONFIG,
    },
    media: {
      albumCornerRadiusPx: 10,
      songChangeFlash: true,
      effectColorMode: "colorful",
      visualizerStyle: "bars",
    },
    calendar: {
      calendarFilterIds: [],
      daysBehind: 0,
      daysAhead: 3,
      showAllDayEvents: true,
      showMultiDayEvents: true,
    },
    files: {
      defaultDropMode: "reference",
      pipelines: BUILTIN_PIPELINES.map((p) => ({
        ...p,
        steps: p.steps.map((s) => ({ ...s })),
      })),
    },
    glass: { ...DARK_GLASS_TOKENS, morphSpring: { ...DARK_GLASS_TOKENS.morphSpring } },
    activities: {
      media: true,
      calendar: false,
      power: true,
      timer: true,
      hud: false,
      notifications: false,
    },
    widgets: {
      notesMode: "markdown",
    },
  };
}

function isRecord(val: unknown): val is Record<string, unknown> {
  return typeof val === "object" && val !== null && !Array.isArray(val);
}

function numIn(val: unknown, fallback: number, min: number, max: number): number {
  if (typeof val !== "number" || !Number.isFinite(val)) return fallback;
  return Math.max(min, Math.min(max, val));
}

function boolOr(val: unknown, fallback: boolean): boolean {
  return typeof val === "boolean" ? val : fallback;
}

function strOr(val: unknown, fallback: string): string {
  return typeof val === "string" && val.trim().length > 0 ? val : fallback;
}

function migrateGlass(rawGlass: unknown, base: GlassTokens): GlassTokens {
  if (!isRecord(rawGlass)) return base;
  const theme = rawGlass.theme === "light" ? "light" : "dark";
  const themeBase = theme === "light" ? LIGHT_GLASS_TOKENS : base;
  const springRaw = isRecord(rawGlass.morphSpring) ? rawGlass.morphSpring : {};
  return {
    theme,
    blurPx: numIn(rawGlass.blurPx, themeBase.blurPx, 0, 48),
    saturationPct: numIn(rawGlass.saturationPct, themeBase.saturationPct, 100, 260),
    tintColor: strOr(rawGlass.tintColor, themeBase.tintColor),
    tintOpacity: numIn(rawGlass.tintOpacity, themeBase.tintOpacity, 0, 1),
    specularIntensity: numIn(rawGlass.specularIntensity, themeBase.specularIntensity, 0, 1),
    specularRadiusPx: numIn(rawGlass.specularRadiusPx, themeBase.specularRadiusPx, 60, 340),
    rimOpacity: numIn(rawGlass.rimOpacity, themeBase.rimOpacity, 0, 1),
    rimWidthPx: numIn(rawGlass.rimWidthPx, themeBase.rimWidthPx, 0.5, 4),
    refractionStrength: numIn(rawGlass.refractionStrength, themeBase.refractionStrength, 0, 45),
    innerShadowOpacity: numIn(rawGlass.innerShadowOpacity, themeBase.innerShadowOpacity, 0, 0.9),
    idleRadiusPx: numIn(rawGlass.idleRadiusPx, themeBase.idleRadiusPx, 8, 40),
    peekRadiusPx: numIn(rawGlass.peekRadiusPx, themeBase.peekRadiusPx, 8, 40),
    compactRadiusPx: numIn(rawGlass.compactRadiusPx, themeBase.compactRadiusPx, 8, 40),
    expandedRadiusPx: numIn(rawGlass.expandedRadiusPx, themeBase.expandedRadiusPx, 10, 44),
    morphSpring: {
      stiffness: numIn(springRaw.stiffness, themeBase.morphSpring.stiffness, 120, 700),
      damping: numIn(springRaw.damping, themeBase.morphSpring.damping, 12, 60),
      mass: numIn(springRaw.mass, themeBase.morphSpring.mass, 0.4, 2.5),
    },
    contentSpring: { ...themeBase.contentSpring },
    rimSpring: { ...themeBase.rimSpring },
  };
}

function sanitizePipelines(raw: unknown, fallback: PipelineDefinition[]): PipelineDefinition[] {
  if (!Array.isArray(raw)) return fallback;
  const out: PipelineDefinition[] = [];
  for (const item of raw) {
    if (!isRecord(item) || typeof item.id !== "string" || typeof item.name !== "string") {
      continue;
    }
    if (!Array.isArray(item.steps)) continue;
    const validSteps = item.steps.filter((st): st is PipelineDefinition["steps"][number] => {
      if (!isRecord(st) || typeof st.kind !== "string") return false;
      if (st.kind === "copy_to_folder") {
        return typeof st.destination === "string" && typeof st.overwrite === "boolean";
      }
      if (st.kind === "zip_archive") {
        return (
          typeof st.archive_name === "string" &&
          (st.destination === null || typeof st.destination === "string")
        );
      }
      if (st.kind === "rename_pattern") {
        return typeof st.pattern === "string";
      }
      if (st.kind === "open_with_app") {
        return typeof st.app_target === "string";
      }
      return false;
    });
    out.push({
      id: item.id,
      name: item.name,
      description: typeof item.description === "string" ? item.description : "",
      enabled: boolOr(item.enabled, true),
      built_in: boolOr(item.built_in, false),
      steps: validSteps,
    });
  }
  return out.length > 0 ? out : fallback;
}

/**
 * Migrates missing, v1, or partial v2 settings payloads cleanly into `BNotchSettingsV2`.
 */
export function migrateSettings(raw: unknown): BNotchSettingsV2 {
  const defaults = createDefaultSettingsV2();
  if (!isRecord(raw)) {
    return defaults;
  }

  // Handle v1 flat keys from Prompt 1-3 stores
  const v1Display = raw.display;
  const v1Providers = isRecord(raw.enabled_providers) ? raw.enabled_providers : null;

  const genRaw = isRecord(raw.general) ? raw.general : {};
  const displayRaw = genRaw.display ?? v1Display;
  const display: DisplayMode =
    displayRaw === "active" || displayRaw === "all" ? displayRaw : "primary";

  const gestRaw = isRecord(raw.gestures) ? raw.gestures : {};
  const mediaRaw = isRecord(raw.media) ? raw.media : {};
  const calRaw = isRecord(raw.calendar) ? raw.calendar : {};
  const filesRaw = isRecord(raw.files) ? raw.files : {};
  const actRaw = isRecord(raw.activities) ? raw.activities : {};
  const widgetsRaw = isRecord(raw.widgets) ? raw.widgets : {};

  return {
    schemaVersion: SETTINGS_SCHEMA_VERSION,
    general: {
      display,
      launchAtLogin: boolOr(genRaw.launchAtLogin, defaults.general.launchAtLogin),
      toggleShortcut: strOr(genRaw.toggleShortcut, defaults.general.toggleShortcut),
      language: "en",
    },
    gestures: {
      enabled: boolOr(gestRaw.enabled, defaults.gestures.enabled),
      invertVertical: boolOr(gestRaw.invertVertical, defaults.gestures.invertVertical),
      invertHorizontal: boolOr(gestRaw.invertHorizontal, defaults.gestures.invertHorizontal),
      verticalThresholdPx: numIn(
        gestRaw.verticalThresholdPx,
        defaults.gestures.verticalThresholdPx,
        12,
        160,
      ),
      horizontalThresholdPx: numIn(
        gestRaw.horizontalThresholdPx,
        defaults.gestures.horizontalThresholdPx,
        12,
        160,
      ),
      cooldownMs: numIn(gestRaw.cooldownMs, defaults.gestures.cooldownMs, 80, 1000),
      inactivityTimeoutMs: numIn(
        gestRaw.inactivityTimeoutMs,
        defaults.gestures.inactivityTimeoutMs,
        2000,
        120_000,
      ),
      alwaysOpenOnHover: boolOr(gestRaw.alwaysOpenOnHover, defaults.gestures.alwaysOpenOnHover),
      autoReturnDismissed: boolOr(
        gestRaw.autoReturnDismissed,
        defaults.gestures.autoReturnDismissed,
      ),
      autoReturnDelayMs: numIn(
        gestRaw.autoReturnDelayMs,
        defaults.gestures.autoReturnDelayMs,
        2000,
        120_000,
      ),
    },
    media: {
      albumCornerRadiusPx: numIn(
        mediaRaw.albumCornerRadiusPx,
        defaults.media.albumCornerRadiusPx,
        0,
        22,
      ),
      songChangeFlash: boolOr(mediaRaw.songChangeFlash, defaults.media.songChangeFlash),
      effectColorMode: mediaRaw.effectColorMode === "white" ? "white" : "colorful",
      visualizerStyle:
        mediaRaw.visualizerStyle === "waves" || mediaRaw.visualizerStyle === "pulse"
          ? mediaRaw.visualizerStyle
          : "bars",
    },
    calendar: {
      calendarFilterIds: Array.isArray(calRaw.calendarFilterIds)
        ? calRaw.calendarFilterIds.filter((x): x is string => typeof x === "string")
        : [],
      daysBehind: Math.round(numIn(calRaw.daysBehind, defaults.calendar.daysBehind, 0, 7)),
      daysAhead: Math.round(numIn(calRaw.daysAhead, defaults.calendar.daysAhead, 1, 30)),
      showAllDayEvents: boolOr(calRaw.showAllDayEvents, defaults.calendar.showAllDayEvents),
      showMultiDayEvents: boolOr(calRaw.showMultiDayEvents, defaults.calendar.showMultiDayEvents),
    },
    files: {
      defaultDropMode: filesRaw.defaultDropMode === "copy" ? "copy" : "reference",
      pipelines: sanitizePipelines(filesRaw.pipelines, defaults.files.pipelines),
    },
    glass: migrateGlass(raw.glass, defaults.glass),
    activities: {
      media: boolOr(actRaw.media ?? v1Providers?.media, defaults.activities.media),
      calendar: boolOr(actRaw.calendar ?? v1Providers?.calendar, defaults.activities.calendar),
      power: boolOr(actRaw.power ?? v1Providers?.power, defaults.activities.power),
      timer: boolOr(actRaw.timer, defaults.activities.timer),
      hud: boolOr(actRaw.hud ?? v1Providers?.hud, defaults.activities.hud),
      notifications: boolOr(
        actRaw.notifications ?? v1Providers?.notifications,
        defaults.activities.notifications,
      ),
    },
    widgets: {
      notesMode: widgetsRaw.notesMode === "plain" ? "plain" : "markdown",
    },
  };
}

export function exportSettingsJson(settings: BNotchSettingsV2): string {
  return JSON.stringify(settings, null, 2);
}

export function parseAndMigrateImportedJson(
  jsonText: string,
): { ok: true; settings: BNotchSettingsV2 } | { ok: false; error: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch (err: unknown) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Invalid JSON syntax",
    };
  }

  if (!isRecord(parsed)) {
    return { ok: false, error: "Settings JSON must be an object." };
  }

  const recognizedKeys = [
    "schemaVersion",
    "general",
    "gestures",
    "media",
    "calendar",
    "files",
    "glass",
    "activities",
    "display",
  ];
  const hasKnown = recognizedKeys.some((k) => k in parsed);
  if (!hasKnown) {
    return {
      ok: false,
      error: "JSON does not appear to be a valid BNotch settings backup.",
    };
  }

  if (
    "schemaVersion" in parsed &&
    typeof parsed.schemaVersion === "number" &&
    parsed.schemaVersion > SETTINGS_SCHEMA_VERSION
  ) {
    return {
      ok: false,
      error: `Unsupported settings schema v${parsed.schemaVersion} (max supported: v${SETTINGS_SCHEMA_VERSION}).`,
    };
  }

  return { ok: true, settings: migrateSettings(parsed) };
}
