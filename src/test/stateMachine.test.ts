import { describe, expect, it } from "vitest";
import {
  createInitialMachineState,
  DEFAULT_ENGINE_CONFIG,
  transitionIsland,
} from "../engine/stateMachine";

describe("island stateMachine", () => {
  it("opens quick peek on hover and returns to idle on leave", () => {
    let state = createInitialMachineState();
    expect(state.view).toEqual({ kind: "idle" });

    state = transitionIsland(state, { type: "hover" });
    expect(state.hovered).toBe(true);
    expect(state.view).toEqual({ kind: "peek", activityId: null });

    state = transitionIsland(state, { type: "leave" });
    expect(state.hovered).toBe(false);
    expect(state.view).toEqual({ kind: "idle" });
  });

  it("supports alwaysOpenOnHover option", () => {
    const cfg = { ...DEFAULT_ENGINE_CONFIG, alwaysOpenOnHover: true };
    let state = createInitialMachineState();
    state = transitionIsland(state, { type: "hover" }, cfg);
    expect(state.view).toEqual({ kind: "expanded" });
  });

  it("opens on click or swipeDown and closes on swipeUp or timeout", () => {
    let state = createInitialMachineState();
    state = transitionIsland(state, { type: "click" });
    expect(state.view).toEqual({ kind: "expanded" });

    state = transitionIsland(state, { type: "timeout" });
    expect(state.view).toEqual({ kind: "idle" });

    state = transitionIsland(state, { type: "swipeDown" });
    expect(state.view).toEqual({ kind: "expanded" });

    state = transitionIsland(state, { type: "swipeUp" });
    expect(state.view).toEqual({ kind: "idle" });
  });

  it("never closes expanded state while typingLock is active", () => {
    let state = createInitialMachineState();
    state = transitionIsland(state, { type: "click" });
    state = transitionIsland(state, { type: "typingLock", locked: true });
    state = transitionIsland(state, { type: "leave" });
    state = transitionIsland(state, { type: "timeout" });
    state = transitionIsland(state, { type: "swipeUp" });
    expect(state.view).toEqual({ kind: "expanded" });

    state = transitionIsland(state, { type: "typingLock", locked: false });
    state = transitionIsland(state, { type: "timeout" });
    expect(state.view).toEqual({ kind: "idle" });
  });

  it("does not timeout while pointer is hovering", () => {
    let state = createInitialMachineState();
    state = transitionIsland(state, { type: "hover" });
    state = transitionIsland(state, { type: "click" });
    state = transitionIsland(state, { type: "timeout" });
    expect(state.view).toEqual({ kind: "expanded" });
  });

  it("prioritizes higher-priority activities and cycles on swipeLeft/swipeRight", () => {
    let state = createInitialMachineState();
    state = transitionIsland(state, {
      type: "activityStarted",
      activityId: "timer",
      priority: 10,
      timestamp: 1,
    });
    expect(state.view).toEqual({ kind: "compact", activityId: "timer" });

    state = transitionIsland(state, {
      type: "activityStarted",
      activityId: "media",
      priority: 30,
      timestamp: 2,
    });
    expect(state.view).toEqual({ kind: "compact", activityId: "media" });

    state = transitionIsland(state, { type: "swipeLeft" });
    expect(state.view).toEqual({ kind: "compact", activityId: "timer" });
    expect(state.lastNavigationIntent?.direction).toBe("next");

    state = transitionIsland(state, { type: "swipeRight" });
    expect(state.view).toEqual({ kind: "compact", activityId: "media" });
    expect(state.lastNavigationIntent?.direction).toBe("previous");

    state = transitionIsland(state, { type: "activityEnded", activityId: "media" });
    expect(state.view).toEqual({ kind: "compact", activityId: "timer" });
  });

  it("dismisses compact activity on swipeUp and supports configurable auto-return", () => {
    let state = createInitialMachineState();
    state = transitionIsland(state, {
      type: "activityStarted",
      activityId: "timer",
      priority: 20,
    });
    state = transitionIsland(state, { type: "swipeUp" });
    expect(state.view).toEqual({ kind: "idle" });
    expect(state.dismissedIds).toContain("timer");

    // Disabled auto-return keeps activity dismissed
    const disabledCfg = { ...DEFAULT_ENGINE_CONFIG, autoReturnDismissed: false };
    state = transitionIsland(state, { type: "autoReturn", activityId: "timer" }, disabledCfg);
    expect(state.view).toEqual({ kind: "idle" });

    // Enabled auto-return restores compact view
    state = transitionIsland(
      state,
      { type: "autoReturn", activityId: "timer" },
      DEFAULT_ENGINE_CONFIG,
    );
    expect(state.view).toEqual({ kind: "compact", activityId: "timer" });
    expect(state.dismissedIds).toEqual([]);
  });
});
