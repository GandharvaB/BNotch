import {
  TimerSuiteCompactLeading,
  TimerSuiteCompactTrailing,
  TimerSuitePeekView,
  TimerSuiteWidget,
} from "../../components/widgets/TimerSuiteWidget";
import { formatTimerSeconds, useTimerSuiteStore } from "../../store/timerSuiteStore";
import type { ActivityPlugin, WidgetPlugin } from "../registry";

export const formatCountdown = formatTimerSeconds;
export const useDemoTimerStore = useTimerSuiteStore;

export const timerActivityPlugin: ActivityPlugin = {
  id: "demo-timer",
  name: "Demo Timer",
  priority: 50,
  renderLeading: () => <TimerSuiteCompactLeading />,
  renderTrailing: () => <TimerSuiteCompactTrailing />,
  renderPeek: () => <TimerSuitePeekView />,
};

export function createTimerWidgetPlugin(callbacks: {
  onStartActivity: () => void;
  onEndActivity: () => void;
}): WidgetPlugin {
  return {
    id: "demo-timer",
    name: "Timer & Pomodoro",
    cellWidth: 4,
    settingsSchema: {
      presetMinutes: {
        type: "number",
        label: "Default minutes",
        default: 5,
        min: 1,
        max: 60,
        step: 1,
      },
    },
    renderExpanded: ({ settings, setTypingLock }) => (
      <TimerSuiteWidget
        presetMinutes={Number(settings.presetMinutes ?? 5)}
        setTypingLock={setTypingLock}
        onStartActivity={callbacks.onStartActivity}
        onEndActivity={callbacks.onEndActivity}
      />
    ),
  };
}
