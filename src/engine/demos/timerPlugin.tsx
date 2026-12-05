import { create } from "zustand";
import type { ActivityPlugin, WidgetPlugin } from "../registry";

interface DemoTimerState {
  durationSec: number;
  remainingSec: number;
  running: boolean;
  label: string;
  start: (seconds?: number) => void;
  pause: () => void;
  reset: () => void;
  tick: () => void;
  setLabel: (label: string) => void;
}

export const useDemoTimerStore = create<DemoTimerState>((set) => ({
  durationSec: 60,
  remainingSec: 60,
  running: false,
  label: "Focus",

  start: (seconds) =>
    set((s) => ({
      durationSec: seconds ?? s.durationSec,
      remainingSec: seconds ?? (s.remainingSec > 0 ? s.remainingSec : s.durationSec),
      running: true,
    })),

  pause: () => set({ running: false }),

  reset: () =>
    set((s) => ({
      running: false,
      remainingSec: s.durationSec,
    })),

  tick: () =>
    set((s) => {
      if (!s.running) return s;
      if (s.remainingSec <= 1) {
        return { running: false, remainingSec: 0 };
      }
      return { remainingSec: s.remainingSec - 1 };
    }),

  setLabel: (label) => set({ label }),
}));

export function formatCountdown(totalSec: number): string {
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

function TimerLeadingBadge() {
  const running = useDemoTimerStore((s) => s.running);
  return (
    <span className="bnotch-slot-leading">
      <span
        className={`bnotch-pulse-dot ${running ? "bnotch-pulse-dot--active" : ""}`}
        aria-hidden="true"
      />
      <span>Timer</span>
    </span>
  );
}

function TimerTrailingReadout() {
  const remainingSec = useDemoTimerStore((s) => s.remainingSec);
  return <span className="bnotch-slot-trailing">{formatCountdown(remainingSec)}</span>;
}

function TimerPeekView() {
  const label = useDemoTimerStore((s) => s.label);
  const remainingSec = useDemoTimerStore((s) => s.remainingSec);
  const running = useDemoTimerStore((s) => s.running);
  const pause = useDemoTimerStore((s) => s.pause);
  const start = useDemoTimerStore((s) => s.start);

  return (
    <div className="bnotch-peek-row">
      <div className="bnotch-peek-meta">
        <span className="bnotch-widget-label">{label || "Demo Timer"}</span>
        <span className="bnotch-peek-time">{formatCountdown(remainingSec)}</span>
      </div>
      <button
        type="button"
        className="bnotch-chip-btn"
        onClick={(e) => {
          e.stopPropagation();
          if (running) pause();
          else start();
        }}
      >
        {running ? "Pause" : "Resume"}
      </button>
    </div>
  );
}

export const timerActivityPlugin: ActivityPlugin = {
  id: "demo-timer",
  name: "Demo Timer",
  priority: 50,
  renderLeading: () => <TimerLeadingBadge />,
  renderTrailing: () => <TimerTrailingReadout />,
  renderPeek: () => <TimerPeekView />,
};

function TimerWidgetBody({
  presetMinutes,
  setTypingLock,
  onStartActivity,
  onEndActivity,
}: {
  presetMinutes: number;
  setTypingLock: (locked: boolean) => void;
  onStartActivity: () => void;
  onEndActivity: () => void;
}) {
  const remainingSec = useDemoTimerStore((s) => s.remainingSec);
  const running = useDemoTimerStore((s) => s.running);
  const label = useDemoTimerStore((s) => s.label);
  const start = useDemoTimerStore((s) => s.start);
  const pause = useDemoTimerStore((s) => s.pause);
  const reset = useDemoTimerStore((s) => s.reset);
  const setLabel = useDemoTimerStore((s) => s.setLabel);

  return (
    <div className="bnotch-widget-card bnotch-timer-card">
      <div className="bnotch-widget-header">
        <span className="bnotch-widget-label">Demo Timer</span>
        <span className="bnotch-timer-readout">{formatCountdown(remainingSec)}</span>
      </div>

      <div className="bnotch-timer-controls">
        <input
          type="text"
          className="bnotch-timer-input"
          value={label}
          placeholder="Label (locks close while typing)"
          aria-label="Timer label"
          onFocus={() => setTypingLock(true)}
          onBlur={() => setTypingLock(false)}
          onChange={(e) => setLabel(e.target.value)}
        />
        <div className="bnotch-timer-actions">
          <button
            type="button"
            className="bnotch-chip-btn bnotch-chip-btn--primary"
            onClick={() => {
              if (running) {
                pause();
              } else {
                const startSeconds = remainingSec > 0 ? undefined : presetMinutes * 60;
                start(startSeconds);
                onStartActivity();
              }
            }}
          >
            {running ? "Pause" : "Start"}
          </button>
          <button
            type="button"
            className="bnotch-chip-btn"
            onClick={() => {
              reset();
              onEndActivity();
            }}
          >
            Reset
          </button>
          <button
            type="button"
            className="bnotch-chip-btn"
            onClick={() => {
              start(presetMinutes * 60);
              onStartActivity();
            }}
          >
            {presetMinutes}m
          </button>
        </div>
      </div>
    </div>
  );
}

export function createTimerWidgetPlugin(callbacks: {
  onStartActivity: () => void;
  onEndActivity: () => void;
}): WidgetPlugin {
  return {
    id: "demo-timer",
    name: "Timer",
    cellWidth: 4,
    settingsSchema: {
      presetMinutes: {
        type: "number",
        label: "Default minutes",
        default: 1,
        min: 1,
        max: 60,
        step: 1,
      },
    },
    renderExpanded: ({ settings, setTypingLock }) => (
      <TimerWidgetBody
        presetMinutes={Number(settings.presetMinutes ?? 1)}
        setTypingLock={setTypingLock}
        onStartActivity={callbacks.onStartActivity}
        onEndActivity={callbacks.onEndActivity}
      />
    ),
  };
}
