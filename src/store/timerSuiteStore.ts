import { create } from "zustand";

export type TimerSuiteMode = "timer" | "stopwatch" | "pomodoro";
export type PomodoroPhase = "focus" | "shortBreak" | "longBreak";

export const POMODORO_DURATIONS: Record<PomodoroPhase, number> = {
  focus: 25 * 60,
  shortBreak: 5 * 60,
  longBreak: 15 * 60,
};

interface TimerSuiteState {
  mode: TimerSuiteMode;
  pomodoroPhase: PomodoroPhase;
  completedPomodoros: number;
  durationSec: number;
  remainingSec: number;
  elapsedSec: number;
  laps: number[];
  running: boolean;
  label: string;

  setMode: (mode: TimerSuiteMode) => void;
  setLabel: (label: string) => void;
  start: (seconds?: number) => void;
  pause: () => void;
  reset: () => void;
  lap: () => void;
  setPomodoroPhase: (phase: PomodoroPhase) => void;
  tick: () => { finishedTimer: boolean; phaseCompleted: PomodoroPhase | null };
}

export const useTimerSuiteStore = create<TimerSuiteState>((set, get) => ({
  mode: "timer",
  pomodoroPhase: "focus",
  completedPomodoros: 0,
  durationSec: 60,
  remainingSec: 60,
  elapsedSec: 0,
  laps: [],
  running: false,
  label: "Focus",

  setMode: (mode) => {
    if (mode === "pomodoro") {
      const phase = get().pomodoroPhase;
      const dur = POMODORO_DURATIONS[phase];
      set({
        mode,
        running: false,
        durationSec: dur,
        remainingSec: dur,
        label: phase === "focus" ? "Focus" : phase === "shortBreak" ? "Short Break" : "Long Break",
      });
      return;
    }
    if (mode === "stopwatch") {
      set({ mode, running: false, elapsedSec: 0, laps: [], label: "Stopwatch" });
      return;
    }
    set({ mode: "timer", running: false, durationSec: 60, remainingSec: 60, label: "Focus" });
  },

  setLabel: (label) => set({ label }),

  start: (seconds) => {
    const state = get();
    if (state.mode === "stopwatch") {
      set({ running: true });
      return;
    }
    set({
      durationSec: seconds ?? state.durationSec,
      remainingSec: seconds ?? (state.remainingSec > 0 ? state.remainingSec : state.durationSec),
      running: true,
    });
  },

  pause: () => set({ running: false }),

  reset: () => {
    const s = get();
    if (s.mode === "stopwatch") {
      set({ running: false, elapsedSec: 0, laps: [] });
    } else if (s.mode === "pomodoro") {
      const dur = POMODORO_DURATIONS[s.pomodoroPhase];
      set({ running: false, durationSec: dur, remainingSec: dur });
    } else {
      set({ running: false, remainingSec: s.durationSec });
    }
  },

  lap: () => {
    const s = get();
    if (s.mode !== "stopwatch") return;
    set({ laps: [s.elapsedSec, ...s.laps].slice(0, 8) });
  },

  setPomodoroPhase: (phase) => {
    const dur = POMODORO_DURATIONS[phase];
    set({
      mode: "pomodoro",
      pomodoroPhase: phase,
      running: false,
      durationSec: dur,
      remainingSec: dur,
      label: phase === "focus" ? "Focus" : phase === "shortBreak" ? "Short Break" : "Long Break",
    });
  },

  tick: () => {
    const s = get();
    if (!s.running) {
      return { finishedTimer: false, phaseCompleted: null };
    }
    if (s.mode === "stopwatch") {
      set({ elapsedSec: s.elapsedSec + 1 });
      return { finishedTimer: false, phaseCompleted: null };
    }
    if (s.remainingSec <= 1) {
      if (s.mode === "pomodoro") {
        const donePhase = s.pomodoroPhase;
        const nextCycles = donePhase === "focus" ? s.completedPomodoros + 1 : s.completedPomodoros;
        const nextPhase: PomodoroPhase =
          donePhase === "focus" ? (nextCycles % 4 === 0 ? "longBreak" : "shortBreak") : "focus";
        const nextDur = POMODORO_DURATIONS[nextPhase];
        set({
          running: false,
          pomodoroPhase: nextPhase,
          completedPomodoros: nextCycles,
          durationSec: nextDur,
          remainingSec: nextDur,
          label:
            nextPhase === "focus"
              ? "Focus"
              : nextPhase === "shortBreak"
                ? "Short Break"
                : "Long Break",
        });
        return { finishedTimer: false, phaseCompleted: donePhase };
      }
      set({ running: false, remainingSec: 0 });
      return { finishedTimer: true, phaseCompleted: null };
    }

    set({ remainingSec: s.remainingSec - 1 });
    return { finishedTimer: false, phaseCompleted: null };
  },
}));

export function formatTimerSeconds(totalSec: number): string {
  const safe = Math.max(0, Math.floor(totalSec));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}
