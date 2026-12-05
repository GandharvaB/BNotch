import type { ReactNode } from "react";
import { LazyStore } from "@tauri-apps/plugin-store";
import { isTauriRuntime } from "../lib/tauriBridge";

export type WidgetCellWidth = 1 | 2 | 3 | 4 | 5 | 6;

export type WidgetSettingField =
  | {
      type: "boolean";
      label: string;
      default: boolean;
    }
  | {
      type: "number";
      label: string;
      default: number;
      min: number;
      max: number;
      step?: number;
    }
  | {
      type: "select";
      label: string;
      default: string;
      options: { label: string; value: string }[];
    }
  | {
      type: "string";
      label: string;
      default: string;
    };

export type WidgetSettingsSchema = Record<string, WidgetSettingField>;
export type WidgetSettingsValues = Record<string, boolean | number | string>;

export interface ActivityRenderContext {
  activityId: string;
  isPeeking: boolean;
  onDismiss: () => void;
}

export interface ActivityPlugin {
  id: string;
  name: string;
  priority: number;
  timeoutMs?: number;
  renderLeading: (ctx: ActivityRenderContext) => ReactNode;
  renderTrailing: (ctx: ActivityRenderContext) => ReactNode;
  renderPeek?: (ctx: ActivityRenderContext) => ReactNode;
}

export interface WidgetRenderContext {
  widgetId: string;
  settings: WidgetSettingsValues;
  onUpdateSetting: (key: string, value: boolean | number | string) => void;
  setTypingLock: (locked: boolean) => void;
}

export interface WidgetPlugin {
  id: string;
  name: string;
  cellWidth: WidgetCellWidth;
  settingsSchema: WidgetSettingsSchema;
  renderExpanded: (ctx: WidgetRenderContext) => ReactNode;
}

export interface PersistedPluginEntry {
  enabled: boolean;
  order: number;
  settings?: WidgetSettingsValues;
}

export interface PersistedRegistryState {
  activities: Record<string, PersistedPluginEntry>;
  widgets: Record<string, PersistedPluginEntry>;
}

const REGISTRY_STORE_KEY = "registry";
const LOCAL_STORAGE_KEY = "bnotch:registry:v1";

export interface RegistryPersistence {
  load(): Promise<PersistedRegistryState | null>;
  save(state: PersistedRegistryState): Promise<void>;
}

export function createDefaultPersistence(): RegistryPersistence {
  if (isTauriRuntime()) {
    const store = new LazyStore("settings.json");
    return {
      async load() {
        try {
          const raw = await store.get<PersistedRegistryState>(REGISTRY_STORE_KEY);
          return raw ?? null;
        } catch {
          return null;
        }
      },
      async save(state) {
        try {
          await store.set(REGISTRY_STORE_KEY, state);
          await store.save();
        } catch {
          // Ignore recoverable store write errors in dev/headless environments.
        }
      },
    };
  }

  return {
    async load() {
      try {
        const raw = globalThis.localStorage?.getItem(LOCAL_STORAGE_KEY);
        return raw ? (JSON.parse(raw) as PersistedRegistryState) : null;
      } catch {
        return null;
      }
    },
    async save(state) {
      try {
        globalThis.localStorage?.setItem(LOCAL_STORAGE_KEY, JSON.stringify(state));
      } catch {
        // Ignore storage errors in sandboxed frames.
      }
    },
  };
}

export function extractDefaultSettings(schema: WidgetSettingsSchema): WidgetSettingsValues {
  const out: WidgetSettingsValues = {};
  for (const [key, field] of Object.entries(schema)) {
    out[key] = field.default;
  }
  return out;
}

export interface RegisteredActivityItem {
  plugin: ActivityPlugin;
  enabled: boolean;
  order: number;
}

export interface RegisteredWidgetItem {
  plugin: WidgetPlugin;
  enabled: boolean;
  order: number;
  settings: WidgetSettingsValues;
}

export class PluginRegistry {
  private activities = new Map<string, RegisteredActivityItem>();
  private widgets = new Map<string, RegisteredWidgetItem>();
  private persistence: RegistryPersistence;
  private listeners = new Set<() => void>();
  private persistedSnapshot: PersistedRegistryState | null = null;

  constructor(persistence: RegistryPersistence = createDefaultPersistence()) {
    this.persistence = persistence;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private notify(): void {
    for (const listener of this.listeners) {
      listener();
    }
  }

  registerActivity(plugin: ActivityPlugin, defaultEnabled = true): void {
    const persisted = this.persistedSnapshot?.activities[plugin.id];
    const existing = this.activities.get(plugin.id);
    const order = persisted?.order ?? existing?.order ?? this.activities.size;
    const enabled = persisted?.enabled ?? existing?.enabled ?? defaultEnabled;

    this.activities.set(plugin.id, { plugin, enabled, order });
    this.notify();
  }

  registerWidget(plugin: WidgetPlugin, defaultEnabled = true): void {
    const persisted = this.persistedSnapshot?.widgets[plugin.id];
    const existing = this.widgets.get(plugin.id);
    const order = persisted?.order ?? existing?.order ?? this.widgets.size;
    const enabled = persisted?.enabled ?? existing?.enabled ?? defaultEnabled;
    const defaults = extractDefaultSettings(plugin.settingsSchema);
    const settings: WidgetSettingsValues = {
      ...defaults,
      ...(existing?.settings ?? {}),
      ...(persisted?.settings ?? {}),
    };

    this.widgets.set(plugin.id, { plugin, enabled, order, settings });
    this.notify();
  }

  getActivities(onlyEnabled = false): RegisteredActivityItem[] {
    return Array.from(this.activities.values())
      .filter((item) => !onlyEnabled || item.enabled)
      .sort((a, b) => a.order - b.order);
  }

  getWidgets(onlyEnabled = false): RegisteredWidgetItem[] {
    return Array.from(this.widgets.values())
      .filter((item) => !onlyEnabled || item.enabled)
      .sort((a, b) => a.order - b.order);
  }

  getActivity(id: string): RegisteredActivityItem | undefined {
    return this.activities.get(id);
  }

  getWidget(id: string): RegisteredWidgetItem | undefined {
    return this.widgets.get(id);
  }

  async setActivityEnabled(id: string, enabled: boolean): Promise<void> {
    const item = this.activities.get(id);
    if (!item) return;
    item.enabled = enabled;
    this.notify();
    await this.persist();
  }

  async setWidgetEnabled(id: string, enabled: boolean): Promise<void> {
    const item = this.widgets.get(id);
    if (!item) return;
    item.enabled = enabled;
    this.notify();
    await this.persist();
  }

  async reorderWidgets(orderedIds: string[]): Promise<void> {
    let idx = 0;
    for (const id of orderedIds) {
      const item = this.widgets.get(id);
      if (item) {
        item.order = idx++;
      }
    }
    for (const item of this.widgets.values()) {
      if (!orderedIds.includes(item.plugin.id)) {
        item.order = idx++;
      }
    }
    this.notify();
    await this.persist();
  }

  async reorderActivities(orderedIds: string[]): Promise<void> {
    let idx = 0;
    for (const id of orderedIds) {
      const item = this.activities.get(id);
      if (item) {
        item.order = idx++;
      }
    }
    for (const item of this.activities.values()) {
      if (!orderedIds.includes(item.plugin.id)) {
        item.order = idx++;
      }
    }
    this.notify();
    await this.persist();
  }

  async updateWidgetSetting(
    id: string,
    key: string,
    value: boolean | number | string,
  ): Promise<void> {
    const item = this.widgets.get(id);
    if (!item || !(key in item.plugin.settingsSchema)) return;
    item.settings = { ...item.settings, [key]: value };
    this.notify();
    await this.persist();
  }

  exportState(): PersistedRegistryState {
    const activities: Record<string, PersistedPluginEntry> = {};
    for (const [id, item] of this.activities.entries()) {
      activities[id] = { enabled: item.enabled, order: item.order };
    }
    const widgets: Record<string, PersistedPluginEntry> = {};
    for (const [id, item] of this.widgets.entries()) {
      widgets[id] = { enabled: item.enabled, order: item.order, settings: item.settings };
    }
    return { activities, widgets };
  }

  async hydrate(): Promise<void> {
    const loaded = await this.persistence.load();
    if (!loaded) return;
    this.persistedSnapshot = loaded;

    for (const [id, entry] of Object.entries(loaded.activities ?? {})) {
      const item = this.activities.get(id);
      if (item) {
        item.enabled = entry.enabled;
        item.order = entry.order;
      }
    }

    for (const [id, entry] of Object.entries(loaded.widgets ?? {})) {
      const item = this.widgets.get(id);
      if (item) {
        item.enabled = entry.enabled;
        item.order = entry.order;
        if (entry.settings) {
          item.settings = {
            ...extractDefaultSettings(item.plugin.settingsSchema),
            ...entry.settings,
          };
        }
      }
    }

    this.notify();
  }

  async persist(): Promise<void> {
    const snapshot = this.exportState();
    this.persistedSnapshot = snapshot;
    await this.persistence.save(snapshot);
  }
}
