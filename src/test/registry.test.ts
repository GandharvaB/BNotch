import { describe, expect, it } from "vitest";
import { clockWidgetPlugin } from "../engine/demos/clockPlugin";
import {
  createTimerWidgetPlugin,
  formatCountdown,
  timerActivityPlugin,
} from "../engine/demos/timerPlugin";
import {
  PluginRegistry,
  type PersistedRegistryState,
  type RegistryPersistence,
} from "../engine/registry";

function createMemoryPersistence(
  initial: PersistedRegistryState | null = null,
): RegistryPersistence {
  let stored = initial;
  return {
    async load() {
      return stored;
    },
    async save(state) {
      stored = state;
    },
  };
}

describe("PluginRegistry", () => {
  it("registers activities and widgets with defaults and persists enable/order/settings", async () => {
    const persistence = createMemoryPersistence();
    const reg = new PluginRegistry(persistence);

    reg.registerActivity(timerActivityPlugin);
    reg.registerWidget(clockWidgetPlugin);
    const timerWidget = createTimerWidgetPlugin({
      onStartActivity: () => {},
      onEndActivity: () => {},
    });
    reg.registerWidget(timerWidget);

    expect(reg.getActivities(true)).toHaveLength(1);
    expect(reg.getWidgets(true).map((w) => w.plugin.id)).toEqual(["demo-clock", "demo-timer"]);
    expect(reg.getWidget("demo-clock")?.settings).toEqual({ format24h: false, showSeconds: true });

    await reg.updateWidgetSetting("demo-clock", "format24h", true);
    await reg.reorderWidgets(["demo-timer", "demo-clock"]);
    await reg.setWidgetEnabled("demo-timer", false);

    // Hydrate into a fresh registry from persisted state
    const restored = new PluginRegistry(persistence);
    restored.registerActivity(timerActivityPlugin);
    restored.registerWidget(clockWidgetPlugin);
    restored.registerWidget(timerWidget);
    await restored.hydrate();

    expect(restored.getWidgets(false).map((w) => w.plugin.id)).toEqual([
      "demo-timer",
      "demo-clock",
    ]);
    expect(restored.getWidget("demo-timer")?.enabled).toBe(false);
    expect(restored.getWidget("demo-clock")?.settings.format24h).toBe(true);
  });

  it("formats countdown helper cleanly", () => {
    expect(formatCountdown(0)).toBe("00:00");
    expect(formatCountdown(65)).toBe("01:05");
  });
});
