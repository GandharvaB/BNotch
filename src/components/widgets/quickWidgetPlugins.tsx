import { lazy, Suspense } from "react";
import type { PluginRegistry, WidgetPlugin } from "../../engine/registry";

const LazyFilesTrayWidget = lazy(() => import("../FilesTrayWidget"));
const LazyNotesWidget = lazy(() => import("./NotesWidget"));
const LazyTodosWidget = lazy(() => import("./TodosWidget"));
const LazyBatteryWidget = lazy(() => import("./BatteryWidget"));
const LazyMirrorWidget = lazy(() => import("./MirrorWidget"));

function LazyFallback({ label }: { label: string }) {
  return (
    <div className="bnotch-widget-card">
      <span className="bnotch-widget-label">{label}</span>
      <span className="bnotch-peek-subtitle">Loading...</span>
    </div>
  );
}

export const filesTrayWidgetPlugin: WidgetPlugin = {
  id: "quick-files-tray",
  name: "Files Tray",
  cellWidth: 3,
  settingsSchema: {},
  renderExpanded: () => (
    <Suspense fallback={<LazyFallback label="Files Tray" />}>
      <LazyFilesTrayWidget />
    </Suspense>
  ),
};

export const notesWidgetPlugin: WidgetPlugin = {
  id: "quick-notes",
  name: "Notes",
  cellWidth: 3,
  settingsSchema: {
    previewMode: { type: "boolean", label: "Markdown preview", default: false },
  },
  renderExpanded: (ctx) => (
    <Suspense fallback={<LazyFallback label="Notes" />}>
      <LazyNotesWidget ctx={ctx} />
    </Suspense>
  ),
};

export const todosWidgetPlugin: WidgetPlugin = {
  id: "quick-todos",
  name: "To-dos",
  cellWidth: 3,
  settingsSchema: {},
  renderExpanded: (ctx) => (
    <Suspense fallback={<LazyFallback label="To-dos" />}>
      <LazyTodosWidget ctx={ctx} />
    </Suspense>
  ),
};

export const batteryWidgetPlugin: WidgetPlugin = {
  id: "quick-battery",
  name: "Battery",
  cellWidth: 2,
  settingsSchema: {},
  renderExpanded: () => (
    <Suspense fallback={<LazyFallback label="Battery" />}>
      <LazyBatteryWidget />
    </Suspense>
  ),
};

export const mirrorWidgetPlugin: WidgetPlugin = {
  id: "quick-mirror",
  name: "Mirror",
  cellWidth: 2,
  settingsSchema: {},
  renderExpanded: () => (
    <Suspense fallback={<LazyFallback label="Mirror" />}>
      <LazyMirrorWidget />
    </Suspense>
  ),
};

export function registerQuickWidgets(registry: PluginRegistry): void {
  registry.registerWidget(filesTrayWidgetPlugin);
  registry.registerWidget(notesWidgetPlugin);
  registry.registerWidget(todosWidgetPlugin);
  registry.registerWidget(batteryWidgetPlugin);
  registry.registerWidget(mirrorWidgetPlugin);
}
