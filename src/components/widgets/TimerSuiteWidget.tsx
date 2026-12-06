import { useTranslation } from "react-i18next";
import { useEngineStore } from "../../engine/engineStore";
import {
  formatTimerSeconds,
  useTimerSuiteStore,
  type PomodoroPhase,
  type TimerSuiteMode,
} from "../../store/timerSuiteStore";

const MODES: TimerSuiteMode[] = ["timer", "stopwatch", "pomodoro"];

export function TimerSuiteCompactLeading() {
  const mode = useTimerSuiteStore((s) => s.mode);
  const running = useTimerSuiteStore((s) => s.running);
  const label = useTimerSuiteStore((s) => s.label);
  const displayLabel =
    mode === "pomodoro" ? label || "Focus" : mode === "stopwatch" ? "Stopwatch" : label || "Timer";

  return (
    <span className="bnotch-slot-leading" data-testid="timer-suite-compact-leading">
      <span
        className={`bnotch-pulse-dot ${running ? "bnotch-pulse-dot--active" : ""}`}
        aria-hidden="true"
      />
      <span className="bnotch-truncate">{displayLabel}</span>
    </span>
  );
}

export function TimerSuiteCompactTrailing() {
  const mode = useTimerSuiteStore((s) => s.mode);
  const remainingSec = useTimerSuiteStore((s) => s.remainingSec);
  const elapsedSec = useTimerSuiteStore((s) => s.elapsedSec);
  const shown = mode === "stopwatch" ? elapsedSec : remainingSec;

  return (
    <span className="bnotch-slot-trailing" data-testid="timer-suite-compact-trailing">
      {formatTimerSeconds(shown)}
    </span>
  );
}

export function TimerSuitePeekView() {
  const mode = useTimerSuiteStore((s) => s.mode);
  const label = useTimerSuiteStore((s) => s.label);
  const remainingSec = useTimerSuiteStore((s) => s.remainingSec);
  const elapsedSec = useTimerSuiteStore((s) => s.elapsedSec);
  const running = useTimerSuiteStore((s) => s.running);
  const pause = useTimerSuiteStore((s) => s.pause);
  const start = useTimerSuiteStore((s) => s.start);

  const shown = mode === "stopwatch" ? elapsedSec : remainingSec;

  return (
    <div className="bnotch-peek-row">
      <div className="bnotch-peek-meta">
        <span className="bnotch-widget-label">{label || "Timer"}</span>
        <span className="bnotch-peek-time">{formatTimerSeconds(shown)}</span>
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

export function TimerSuiteWidget({
  presetMinutes = 5,
  setTypingLock,
  onStartActivity,
  onEndActivity,
}: {
  presetMinutes?: number;
  setTypingLock?: (locked: boolean) => void;
  onStartActivity?: () => void;
  onEndActivity?: () => void;
}) {
  const { t } = useTranslation();
  const dispatch = useEngineStore((s) => s.dispatch);
  const mode = useTimerSuiteStore((s) => s.mode);
  const pomodoroPhase = useTimerSuiteStore((s) => s.pomodoroPhase);
  const completedPomodoros = useTimerSuiteStore((s) => s.completedPomodoros);
  const remainingSec = useTimerSuiteStore((s) => s.remainingSec);
  const elapsedSec = useTimerSuiteStore((s) => s.elapsedSec);
  const laps = useTimerSuiteStore((s) => s.laps);
  const running = useTimerSuiteStore((s) => s.running);
  const label = useTimerSuiteStore((s) => s.label);
  const setMode = useTimerSuiteStore((s) => s.setMode);
  const setLabel = useTimerSuiteStore((s) => s.setLabel);
  const start = useTimerSuiteStore((s) => s.start);
  const pause = useTimerSuiteStore((s) => s.pause);
  const reset = useTimerSuiteStore((s) => s.reset);
  const lap = useTimerSuiteStore((s) => s.lap);
  const setPomodoroPhase = useTimerSuiteStore((s) => s.setPomodoroPhase);

  const lockTyping =
    setTypingLock ?? ((locked: boolean) => dispatch({ type: "typingLock", locked }));
  const triggerStart =
    onStartActivity ??
    (() =>
      dispatch({
        type: "activityStarted",
        activityId: "demo-timer",
        priority: 50,
        timestamp: Date.now(),
      }));
  const triggerEnd =
    onEndActivity ??
    (() =>
      dispatch({
        type: "activityEnded",
        activityId: "demo-timer",
      }));

  const readout = formatTimerSeconds(mode === "stopwatch" ? elapsedSec : remainingSec);

  const onModeKeyDown = (idx: number, key: string) => {
    if (key === "ArrowRight") {
      setMode(MODES[(idx + 1) % MODES.length]);
    } else if (key === "ArrowLeft") {
      setMode(MODES[(idx - 1 + MODES.length) % MODES.length]);
    }
  };

  return (
    <div className="bnotch-widget-card bnotch-timer-card" data-testid="timer-suite-widget">
      <div className="bnotch-widget-header">
        <span className="bnotch-widget-label">Demo Timer · {t(`widgets.timer.modes.${mode}`)}</span>
        <span className="bnotch-timer-readout" data-testid="timer-suite-readout">
          {readout}
        </span>
      </div>

      <div className="bnotch-segmented" role="tablist" aria-label="Timer modes">
        {MODES.map((m, idx) => (
          <button
            key={m}
            type="button"
            role="tab"
            aria-selected={mode === m}
            className={`bnotch-chip-btn ${mode === m ? "bnotch-chip-btn--primary" : ""}`}
            onKeyDown={(e) => onModeKeyDown(idx, e.key)}
            onClick={() => setMode(m)}
          >
            {t(`widgets.timer.modes.${m}`)}
          </button>
        ))}
      </div>

      {mode === "timer" ? (
        <input
          type="text"
          className="bnotch-timer-input"
          value={label}
          aria-label="Timer label"
          placeholder="Label (locks close while typing)"
          onFocus={() => lockTyping(true)}
          onBlur={() => lockTyping(false)}
          onChange={(e) => setLabel(e.target.value)}
        />
      ) : null}

      {mode === "pomodoro" ? (
        <div className="bnotch-timer-actions">
          {(["focus", "shortBreak", "longBreak"] as PomodoroPhase[]).map((phase) => (
            <button
              key={phase}
              type="button"
              className={`bnotch-chip-btn ${pomodoroPhase === phase ? "bnotch-chip-btn--primary" : ""}`}
              onClick={() => setPomodoroPhase(phase)}
            >
              {phase === "focus" ? "25m Focus" : phase === "shortBreak" ? "5m" : "15m"}
            </button>
          ))}
          <span className="bnotch-peek-badge">{completedPomodoros} done</span>
        </div>
      ) : null}

      <div className="bnotch-timer-actions">
        <button
          type="button"
          className="bnotch-chip-btn bnotch-chip-btn--primary"
          onClick={() => {
            if (running) {
              pause();
            } else {
              start(mode === "timer" && remainingSec === 0 ? presetMinutes * 60 : undefined);
              triggerStart();
            }
          }}
        >
          {running ? t("widgets.timer.pause") : t("widgets.timer.start")}
        </button>

        {mode === "stopwatch" ? (
          <button type="button" className="bnotch-chip-btn" onClick={() => lap()}>
            {t("widgets.timer.lap")}
          </button>
        ) : null}

        <button
          type="button"
          className="bnotch-chip-btn"
          onClick={() => {
            reset();
            triggerEnd();
          }}
        >
          {t("widgets.timer.reset")}
        </button>

        {mode === "timer" ? (
          <button
            type="button"
            className="bnotch-chip-btn"
            onClick={() => {
              start(presetMinutes * 60);
              triggerStart();
            }}
          >
            {presetMinutes}m
          </button>
        ) : null}
      </div>

      {mode === "stopwatch" && laps.length > 0 ? (
        <div className="bnotch-lap-list" data-testid="stopwatch-laps">
          {laps.slice(0, 3).map((sec, idx) => (
            <span key={idx} className="bnotch-peek-badge">
              L{laps.length - idx} {formatTimerSeconds(sec)}
            </span>
          ))}
        </div>
      ) : null}
    </div>
  );
}

export default TimerSuiteWidget;
