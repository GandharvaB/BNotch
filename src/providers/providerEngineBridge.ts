import { createElement } from "react";
import { useEngineStore, islandRegistry } from "../engine/engineStore";
import type { ActivityPlugin, WidgetPlugin } from "../engine/registry";
import {
  MediaCompactLeading,
  MediaCompactTrailing,
  MediaPeekView,
  MediaWidgetCard,
} from "../components/MediaActivity";
import {
  CalendarCompactLeading,
  CalendarCompactTrailing,
  CalendarPeekView,
  CalendarWidgetCard,
} from "../components/CalendarActivity";
import { PowerCompactLeading, PowerCompactTrailing } from "../components/PowerBadge";
import { NotificationsCard } from "../components/NotificationsCard";
import { useProviderStore } from "./providerStore";
import {
  acquireProviderStream,
  loadInitialProviderMetadata,
  refreshProviderSnapshot,
  sendMediaControl,
} from "./useProvider";
import type { ProviderName } from "../types/generated";

export const liveMediaActivityPlugin: ActivityPlugin = {
  id: "live-media",
  name: "Now Playing",
  priority: 60,
  renderLeading: () => createElement(MediaCompactLeading),
  renderTrailing: () => createElement(MediaCompactTrailing),
  renderPeek: () => createElement(MediaPeekView),
};

export const liveCalendarActivityPlugin: ActivityPlugin = {
  id: "live-calendar",
  name: "Upcoming Event",
  priority: 80,
  renderLeading: () => createElement(CalendarCompactLeading),
  renderTrailing: () => createElement(CalendarCompactTrailing),
  renderPeek: () => createElement(CalendarPeekView),
};

export const livePowerActivityPlugin: ActivityPlugin = {
  id: "live-power",
  name: "Power Cue",
  priority: 70,
  renderLeading: () => createElement(PowerCompactLeading),
  renderTrailing: () => createElement(PowerCompactTrailing),
};

export const liveMediaWidgetPlugin: WidgetPlugin = {
  id: "live-media",
  name: "Now Playing",
  cellWidth: 3,
  settingsSchema: {
    showArtwork: { type: "boolean", label: "Show Artwork", default: true },
  },
  renderExpanded: (ctx) => createElement(MediaWidgetCard, { ctx }),
};

export const liveCalendarWidgetPlugin: WidgetPlugin = {
  id: "live-calendar",
  name: "Calendar",
  cellWidth: 3,
  settingsSchema: {},
  renderExpanded: (ctx) => createElement(CalendarWidgetCard, { ctx }),
};

export const liveNotificationsWidgetPlugin: WidgetPlugin = {
  id: "live-notifications",
  name: "Notifications",
  cellWidth: 3,
  settingsSchema: {},
  renderExpanded: () => createElement(NotificationsCard),
};

let powerCueTimer: ReturnType<typeof setTimeout> | null = null;
let lastNavSeqProcessed = 0;

function clearPowerCueTimer(): void {
  if (powerCueTimer !== null) {
    clearTimeout(powerCueTimer);
    powerCueTimer = null;
  }
}

export function registerLiveProviderPlugins(): void {
  islandRegistry.registerActivity(liveMediaActivityPlugin);
  islandRegistry.registerActivity(liveCalendarActivityPlugin);
  islandRegistry.registerActivity(livePowerActivityPlugin);

  islandRegistry.registerWidget(liveMediaWidgetPlugin);
  islandRegistry.registerWidget(liveCalendarWidgetPlugin);
  islandRegistry.registerWidget(liveNotificationsWidgetPlugin);
}

export function startProviderEngineBridge(): () => void {
  const releaseStream = acquireProviderStream();
  registerLiveProviderPlugins();

  let prevMediaPlaying = false;
  let prevCalendarUrgent = false;
  let prevPowerAc: boolean | null = null;

  const unsubProviders = useProviderStore.subscribe((state) => {
    const mediaState = state.states.media;
    const isPlaying = mediaState.kind === "ready" && mediaState.data.is_playing;
    if (isPlaying !== prevMediaPlaying) {
      prevMediaPlaying = isPlaying;
      if (isPlaying) {
        useEngineStore.getState().dispatch({
          type: "activityStarted",
          activityId: "live-media",
          priority: liveMediaActivityPlugin.priority,
          timestamp: Date.now(),
        });
      } else {
        useEngineStore.getState().dispatch({
          type: "activityEnded",
          activityId: "live-media",
        });
      }
    }

    const calState = state.states.calendar;
    const hasUrgent =
      calState.kind === "ready" &&
      calState.data.events.some((evt) => evt.is_live || evt.starts_soon);
    if (hasUrgent !== prevCalendarUrgent) {
      prevCalendarUrgent = hasUrgent;
      if (hasUrgent) {
        useEngineStore.getState().dispatch({
          type: "activityStarted",
          activityId: "live-calendar",
          priority: liveCalendarActivityPlugin.priority,
          timestamp: Date.now(),
        });
      } else {
        useEngineStore.getState().dispatch({
          type: "activityEnded",
          activityId: "live-calendar",
        });
      }
    }

    const powerState = state.states.power;
    if (powerState.kind === "ready") {
      const nextAc = powerState.data.on_ac_power;
      if (prevPowerAc !== null && !prevPowerAc && nextAc) {
        clearPowerCueTimer();
        useEngineStore.getState().dispatch({
          type: "activityStarted",
          activityId: "live-power",
          priority: livePowerActivityPlugin.priority,
          timestamp: Date.now(),
        });
        powerCueTimer = setTimeout(() => {
          powerCueTimer = null;
          useEngineStore.getState().dispatch({
            type: "activityEnded",
            activityId: "live-power",
          });
        }, 4000);
      }
      prevPowerAc = nextAc;
    }
  });

  lastNavSeqProcessed = useEngineStore.getState().machine.lastNavigationIntent?.seq ?? 0;

  const unsubEngine = useEngineStore.subscribe((state, prevState) => {
    const nextIntent = state.machine.lastNavigationIntent;
    if (!nextIntent || nextIntent.seq === lastNavSeqProcessed) {
      return;
    }
    lastNavSeqProcessed = nextIntent.seq;

    const mediaState = useProviderStore.getState().states.media;
    if (mediaState.kind !== "ready") return;

    const prevView = prevState.machine.view;
    const prevWasMedia =
      (prevView.kind === "compact" || prevView.kind === "peek") &&
      prevView.activityId === "live-media";
    const onlyMediaActive =
      state.machine.activities.length === 1 && state.machine.activities[0]?.id === "live-media";
    const inExpandedWithPlayingMedia =
      state.machine.view.kind === "expanded" && mediaState.data.is_playing;

    if (prevWasMedia || onlyMediaActive || inExpandedWithPlayingMedia) {
      void sendMediaControl({
        action: nextIntent.direction === "next" ? "next" : "previous",
      });
    }
  });

  const allProviders: ProviderName[] = [
    "media",
    "calendar",
    "power",
    "notifications",
    "system",
    "hud",
  ];
  void loadInitialProviderMetadata();
  for (const provider of allProviders) {
    void refreshProviderSnapshot(provider);
  }

  return () => {
    releaseStream();
    unsubProviders();
    unsubEngine();
    clearPowerCueTimer();
  };
}
