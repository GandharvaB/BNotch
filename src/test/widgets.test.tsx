import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CalendarCompactTrailing } from "../components/CalendarActivity";
import { MediaWidgetCard } from "../components/MediaActivity";
import { BatteryWidget } from "../components/widgets/BatteryWidget";
import { MirrorWidget } from "../components/widgets/MirrorWidget";
import { NotesWidget } from "../components/widgets/NotesWidget";
import { TimerSuiteWidget } from "../components/widgets/TimerSuiteWidget";
import { TodosWidget } from "../components/widgets/TodosWidget";
import { filterCalendarEvents } from "../providers/calendarFilter";
import { mockDriver } from "../providers/mockDriver";
import { useProviderStore } from "../providers/providerStore";
import { dispatchMockAction } from "../providers/useProvider";
import { useNotesTodosStore } from "../store/notesTodosStore";
import { createDefaultSettingsV2 } from "../store/settingsSchema";
import { useSettingsStore } from "../store/settingsStore";
import { useTimerSuiteStore } from "../store/timerSuiteStore";
import type { CalendarEvent } from "../types/generated";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("Media, Calendar Filters & Quick Widgets", () => {
  let container: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;

  beforeEach(async () => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    mockDriver.reset({ onboardingCompleted: true });
    useProviderStore.getState().resetStore();
    useNotesTodosStore.getState().resetAll();
    useTimerSuiteStore.setState({
      mode: "timer",
      pomodoroPhase: "focus",
      completedPomodoros: 0,
      durationSec: 60,
      remainingSec: 60,
      elapsedSec: 0,
      laps: [],
      running: false,
      label: "Focus",
    });
    await useSettingsStore.getState().resetAll();
  });

  afterEach(async () => {
    vi.useRealTimers();
    await act(async () => {
      root.unmount();
    });
    container.remove();
  });

  it("renders Media visualizers, white vs colorful effects, marquee on long titles, and song-change flash", async () => {
    const typingSpy = vi.fn();
    await act(async () => {
      await dispatchMockAction({
        command: "mediaSetTrack",
        title: "An Extraordinarily Long Track Title That Scrolls Cleanly",
        artist: "BNotch Orchestra",
        album: "Telemetry",
        is_playing: true,
      });
      root.render(
        <MediaWidgetCard
          ctx={{
            widgetId: "live-media",
            settings: { showArtwork: true },
            onUpdateSetting: () => {},
            setTypingLock: typingSpy,
          }}
        />,
      );
      await Promise.resolve();
    });

    expect(container.querySelector('[data-testid="media-visualizer-bars"]')).not.toBeNull();
    expect(container.querySelector(".bnotch-marquee-track")).not.toBeNull();
    expect(container.querySelector(".bnotch-source-icon")).not.toBeNull();

    await act(async () => {
      await useSettingsStore.getState().updateSettings((curr) => ({
        ...curr,
        media: {
          ...curr.media,
          visualizerStyle: "waves",
          effectColorMode: "white",
          albumCornerRadiusPx: 16,
          songChangeFlash: true,
        },
      }));
    });

    expect(container.querySelector('[data-testid="media-visualizer-waves"]')).not.toBeNull();
    const card = container.querySelector('[data-testid="media-widget-card"]') as HTMLElement;
    expect(card.style.getPropertyValue("--media-accent")).toBe("rgba(255, 255, 255, 0.94)");

    // Song switch triggers songChangeFlash class briefly
    await act(async () => {
      await dispatchMockAction({ command: "mediaNextTrack" });
      await Promise.resolve();
    });
    expect(card.className).toContain("bnotch-song-flash");
  });

  it("filters Calendar events by calendar ID, days window, all-day and multi-day flags", () => {
    const now = Date.now();
    const events: CalendarEvent[] = [
      {
        id: "e1",
        calendar_id: "work",
        calendar_name: "Work",
        title: "Standup",
        start_ms: now + 10 * 60_000,
        end_ms: now + 40 * 60_000,
        all_day: false,
        location: null,
        url: null,
        color: null,
        is_live: false,
        starts_soon: true,
      },
      {
        id: "e2",
        calendar_id: "personal",
        calendar_name: "Personal",
        title: "Holiday",
        start_ms: now + 3600_000,
        end_ms: now + 2 * 86_400_000,
        all_day: true,
        location: null,
        url: null,
        color: null,
        is_live: false,
        starts_soon: false,
      },
    ];

    const settings = createDefaultSettingsV2().calendar;
    settings.calendarFilterIds = ["work"];
    settings.showAllDayEvents = false;
    settings.showMultiDayEvents = false;

    const filtered = filterCalendarEvents(events, settings, now);
    expect(filtered.map((e) => e.id)).toEqual(["e1"]);
  });

  it("shows 'Event in Nm' inside Calendar compact trailing readout", async () => {
    await act(async () => {
      await dispatchMockAction({
        command: "calendarTriggerSoon",
        title: "Design Critique",
        minutes_from_now: 7,
      });
      root.render(<CalendarCompactTrailing />);
      await Promise.resolve();
    });

    const trailing = container.querySelector('[data-testid="calendar-compact-trailing"]');
    expect(trailing?.textContent).toContain("Design Critique");
    expect(trailing?.textContent).toContain("in 7m");
  });

  it("autosaves Notes with Markdown preview and Typing Lock, plus manages To-dos CRUD", async () => {
    vi.useFakeTimers();
    const typingSpy = vi.fn();
    let previewSetting = false;

    await act(async () => {
      root.render(
        <div>
          <NotesWidget
            ctx={{
              widgetId: "quick-notes",
              settings: { previewMode: previewSetting },
              onUpdateSetting: (_k, v) => {
                previewSetting = Boolean(v);
              },
              setTypingLock: typingSpy,
            }}
          />
          <TodosWidget
            ctx={{
              widgetId: "quick-todos",
              settings: {},
              onUpdateSetting: () => {},
              setTypingLock: typingSpy,
            }}
          />
          <BatteryWidget />
        </div>,
      );
      await Promise.resolve();
    });

    const textarea = container.querySelector(".bnotch-notes-textarea") as HTMLTextAreaElement;
    await act(async () => {
      textarea.focus();
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set;
      setter?.call(textarea, "# Release\n- Ship `BNotch`");
      textarea.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(typingSpy).toHaveBeenCalledWith(true);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(400);
    });
    expect(useNotesTodosStore.getState().notesText).toContain("# Release");
    expect(container.querySelector('[data-testid="notes-save-status"]')?.textContent).toBe("Saved");

    // Re-render Notes in Markdown preview mode
    await act(async () => {
      root.render(
        <NotesWidget
          ctx={{
            widgetId: "quick-notes",
            settings: { previewMode: true },
            onUpdateSetting: () => {},
            setTypingLock: typingSpy,
          }}
        />,
      );
    });
    expect(
      container.querySelector('[data-testid="notes-markdown-preview"]')?.textContent,
    ).toContain("Ship BNotch");

    // To-dos store actions
    useNotesTodosStore.getState().addTodo("Verify shortcuts");
    const addedId = useNotesTodosStore.getState().todos[0].id;
    useNotesTodosStore.getState().toggleTodo(addedId);
    expect(useNotesTodosStore.getState().todos[0].done).toBe(true);
    useNotesTodosStore.getState().deleteTodo(addedId);
    expect(useNotesTodosStore.getState().todos).toHaveLength(0);
  });

  it("supports Timer, Stopwatch laps, and Pomodoro phases", async () => {
    await act(async () => {
      root.render(<TimerSuiteWidget />);
    });

    const swTab = Array.from(container.querySelectorAll('[role="tab"]')).find(
      (b) => b.textContent === "Stopwatch",
    );
    await act(async () => {
      swTab?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    expect(useTimerSuiteStore.getState().mode).toBe("stopwatch");

    useTimerSuiteStore.getState().start();
    useTimerSuiteStore.getState().tick();
    useTimerSuiteStore.getState().tick();
    useTimerSuiteStore.getState().lap();
    expect(useTimerSuiteStore.getState().elapsedSec).toBe(2);
    expect(useTimerSuiteStore.getState().laps).toEqual([2]);

    const pomoTab = Array.from(container.querySelectorAll('[role="tab"]')).find(
      (b) => b.textContent === "Pomodoro",
    );
    await act(async () => {
      pomoTab?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    expect(useTimerSuiteStore.getState().mode).toBe("pomodoro");
    expect(useTimerSuiteStore.getState().remainingSec).toBe(25 * 60);
  });

  it("never calls getUserMedia until Mirror camera access button is explicitly clicked", async () => {
    const mockStop = vi.fn();
    const getUserMediaMock = vi.fn().mockResolvedValue({
      getTracks: () => [{ stop: mockStop }],
    });
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: {
        enumerateDevices: vi.fn().mockResolvedValue([{ kind: "videoinput", label: "" }]),
        getUserMedia: getUserMediaMock,
      },
    });

    await act(async () => {
      root.render(<MirrorWidget />);
      await Promise.resolve();
    });

    expect(getUserMediaMock).not.toHaveBeenCalled();
    const reqBtn = container.querySelector('[data-testid="mirror-request-btn"]');
    expect(reqBtn).not.toBeNull();

    await act(async () => {
      reqBtn?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      await Promise.resolve();
    });
    expect(getUserMediaMock).toHaveBeenCalledTimes(1);
    expect(container.querySelector("video.bnotch-mirror-video")).not.toBeNull();
  });

  it("reports clear device-missing or denied camera errors when Mirror request fails", async () => {
    const notFoundErr = new Error("Requested device not found");
    notFoundErr.name = "NotFoundError";
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: {
        enumerateDevices: vi.fn().mockResolvedValue([]),
        getUserMedia: vi.fn().mockRejectedValue(notFoundErr),
      },
    });

    await act(async () => {
      root.render(<MirrorWidget />);
      await Promise.resolve();
    });

    const reqBtn = container.querySelector('[data-testid="mirror-request-btn"]');
    await act(async () => {
      reqBtn?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      await Promise.resolve();
    });
    expect(container.textContent).toContain("No camera detected on this device.");
  });
});
