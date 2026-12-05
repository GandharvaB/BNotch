export type IslandViewState =
  | { kind: "idle" }
  | { kind: "peek"; activityId: string | null }
  | { kind: "compact"; activityId: string }
  | { kind: "expanded" };

export type IslandEvent =
  | { type: "hover" }
  | { type: "leave" }
  | { type: "click" }
  | { type: "swipeUp" }
  | { type: "swipeDown" }
  | { type: "swipeLeft" }
  | { type: "swipeRight" }
  | { type: "activityStarted"; activityId: string; priority?: number; timestamp?: number }
  | { type: "activityEnded"; activityId: string }
  | { type: "timeout" }
  | { type: "typingLock"; locked: boolean }
  | { type: "autoReturn"; activityId: string };

export interface ActiveActivityEntry {
  id: string;
  priority: number;
  startedAt: number;
}

export interface NavigationIntent {
  direction: "next" | "previous";
  seq: number;
}

export interface EngineConfig {
  inactivityTimeoutMs: number;
  alwaysOpenOnHover: boolean;
  autoReturnDismissed: boolean;
  autoReturnDelayMs: number;
}

export const DEFAULT_ENGINE_CONFIG: EngineConfig = {
  inactivityTimeoutMs: 10_000,
  alwaysOpenOnHover: false,
  autoReturnDismissed: true,
  autoReturnDelayMs: 15_000,
};

export interface EngineMachineState {
  view: IslandViewState;
  hovered: boolean;
  typingLocked: boolean;
  activities: ActiveActivityEntry[];
  dismissedIds: string[];
  lastNavigationIntent: NavigationIntent | null;
}

export function createInitialMachineState(): EngineMachineState {
  return {
    view: { kind: "idle" },
    hovered: false,
    typingLocked: false,
    activities: [],
    dismissedIds: [],
    lastNavigationIntent: null,
  };
}

function visibleActivities(
  activities: ActiveActivityEntry[],
  dismissedIds: string[],
): ActiveActivityEntry[] {
  return activities
    .filter((a) => !dismissedIds.includes(a.id))
    .sort((a, b) => b.priority - a.priority || b.startedAt - a.startedAt);
}

function topVisibleActivity(
  activities: ActiveActivityEntry[],
  dismissedIds: string[],
): ActiveActivityEntry | undefined {
  return visibleActivities(activities, dismissedIds)[0];
}

function restingView(activities: ActiveActivityEntry[], dismissedIds: string[]): IslandViewState {
  const top = topVisibleActivity(activities, dismissedIds);
  return top ? { kind: "compact", activityId: top.id } : { kind: "idle" };
}

function cycleActivity(
  activities: ActiveActivityEntry[],
  dismissedIds: string[],
  currentId: string | null,
  direction: "next" | "previous",
): string | null {
  const list = visibleActivities(activities, dismissedIds);
  if (list.length === 0) return null;
  if (!currentId) return list[0].id;
  const idx = list.findIndex((a) => a.id === currentId);
  if (idx === -1) return list[0].id;
  const delta = direction === "next" ? 1 : -1;
  const nextIdx = (idx + delta + list.length) % list.length;
  return list[nextIdx].id;
}

export function transitionIsland(
  state: EngineMachineState,
  event: IslandEvent,
  config: EngineConfig = DEFAULT_ENGINE_CONFIG,
): EngineMachineState {
  switch (event.type) {
    case "hover": {
      if (config.alwaysOpenOnHover) {
        return {
          ...state,
          hovered: true,
          view: { kind: "expanded" },
        };
      }

      if (state.view.kind === "expanded") {
        return { ...state, hovered: true };
      }

      const activeId =
        state.view.kind === "compact"
          ? state.view.activityId
          : state.view.kind === "peek"
            ? state.view.activityId
            : (topVisibleActivity(state.activities, state.dismissedIds)?.id ?? null);

      return {
        ...state,
        hovered: true,
        view: { kind: "peek", activityId: activeId },
      };
    }

    case "leave": {
      if (state.typingLocked) {
        return { ...state, hovered: false };
      }
      if (state.view.kind === "peek") {
        return {
          ...state,
          hovered: false,
          view: restingView(state.activities, state.dismissedIds),
        };
      }
      return { ...state, hovered: false };
    }

    case "click": {
      if (state.view.kind === "expanded") {
        return state;
      }
      return {
        ...state,
        view: { kind: "expanded" },
      };
    }

    case "swipeDown": {
      if (state.view.kind === "expanded") {
        return state;
      }
      return {
        ...state,
        view: { kind: "expanded" },
      };
    }

    case "swipeUp": {
      if (state.typingLocked) {
        return state;
      }
      if (state.view.kind === "expanded") {
        return {
          ...state,
          view: restingView(state.activities, state.dismissedIds),
        };
      }
      if (state.view.kind === "compact" || state.view.kind === "peek") {
        const targetId = state.view.activityId;
        const nextDismissed =
          targetId && !state.dismissedIds.includes(targetId)
            ? [...state.dismissedIds, targetId]
            : state.dismissedIds;
        return {
          ...state,
          view: restingView(state.activities, nextDismissed),
          dismissedIds: nextDismissed,
        };
      }
      return state;
    }

    case "swipeLeft":
    case "swipeRight": {
      const direction = event.type === "swipeLeft" ? "next" : "previous";
      const nextSeq = (state.lastNavigationIntent?.seq ?? 0) + 1;
      let nextView = state.view;

      if (state.view.kind === "compact") {
        const nextId = cycleActivity(
          state.activities,
          state.dismissedIds,
          state.view.activityId,
          direction,
        );
        if (nextId) {
          nextView = { kind: "compact", activityId: nextId };
        }
      } else if (state.view.kind === "peek") {
        const nextId = cycleActivity(
          state.activities,
          state.dismissedIds,
          state.view.activityId,
          direction,
        );
        nextView = { kind: "peek", activityId: nextId };
      }

      return {
        ...state,
        view: nextView,
        lastNavigationIntent: { direction, seq: nextSeq },
      };
    }

    case "activityStarted": {
      const priority = event.priority ?? 10;
      const startedAt = event.timestamp ?? 0;
      const filtered = state.activities.filter((a) => a.id !== event.activityId);
      const nextActivities: ActiveActivityEntry[] = [
        ...filtered,
        { id: event.activityId, priority, startedAt },
      ];
      const nextDismissed = state.dismissedIds.filter((id) => id !== event.activityId);
      const top = topVisibleActivity(nextActivities, nextDismissed);

      let nextView = state.view;
      if (state.view.kind === "idle" && top) {
        nextView = { kind: "compact", activityId: top.id };
      } else if (state.view.kind === "compact" && top) {
        nextView = { kind: "compact", activityId: top.id };
      } else if (state.view.kind === "peek" && top) {
        nextView = { kind: "peek", activityId: top.id };
      }

      return {
        ...state,
        activities: nextActivities,
        dismissedIds: nextDismissed,
        view: nextView,
      };
    }

    case "activityEnded": {
      const nextActivities = state.activities.filter((a) => a.id !== event.activityId);
      const nextDismissed = state.dismissedIds.filter((id) => id !== event.activityId);
      let nextView = state.view;

      if (state.view.kind === "compact" && state.view.activityId === event.activityId) {
        nextView = restingView(nextActivities, nextDismissed);
      } else if (state.view.kind === "peek" && state.view.activityId === event.activityId) {
        const nextTop = topVisibleActivity(nextActivities, nextDismissed);
        nextView = state.hovered
          ? { kind: "peek", activityId: nextTop?.id ?? null }
          : restingView(nextActivities, nextDismissed);
      }

      return {
        ...state,
        activities: nextActivities,
        dismissedIds: nextDismissed,
        view: nextView,
      };
    }

    case "timeout": {
      if (state.hovered || state.typingLocked) {
        return state;
      }
      if (state.view.kind === "expanded" || state.view.kind === "peek") {
        return {
          ...state,
          view: restingView(state.activities, state.dismissedIds),
        };
      }
      return state;
    }

    case "typingLock": {
      return {
        ...state,
        typingLocked: event.locked,
      };
    }

    case "autoReturn": {
      if (!config.autoReturnDismissed) {
        return state;
      }
      const stillActive = state.activities.some((a) => a.id === event.activityId);
      if (!stillActive) {
        return state;
      }
      const nextDismissed = state.dismissedIds.filter((id) => id !== event.activityId);
      const nextView =
        state.view.kind === "idle" ? restingView(state.activities, nextDismissed) : state.view;
      return {
        ...state,
        dismissedIds: nextDismissed,
        view: nextView,
      };
    }
  }
}
