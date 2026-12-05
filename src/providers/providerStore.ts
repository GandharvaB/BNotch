import { create } from "zustand";
import type {
  CalendarSnapshot,
  HudSnapshot,
  MediaSnapshot,
  NotificationSnapshot,
  PermissionDescriptor,
  PowerSnapshot,
  ProviderEnvelope,
  ProviderMode,
  ProviderName,
  ProviderState,
  SystemSnapshot,
} from "../types/generated";

export type ProviderSnapshotMap = {
  media: MediaSnapshot;
  calendar: CalendarSnapshot;
  power: PowerSnapshot;
  notifications: NotificationSnapshot;
  system: SystemSnapshot;
  hud: HudSnapshot;
};

export type ProviderStateMap = {
  [K in ProviderName]: ProviderState<ProviderSnapshotMap[K]>;
};

export type ProviderConnectionStatus = "idle" | "connected" | "reconnecting";

export const INITIAL_PROVIDER_STATES: ProviderStateMap = {
  media: { kind: "disabled" },
  calendar: { kind: "disabled" },
  power: { kind: "disabled" },
  notifications: { kind: "disabled" },
  system: { kind: "disabled" },
  hud: { kind: "disabled" },
};

const INITIAL_CONNECTION_STATUS: Record<ProviderName, ProviderConnectionStatus> = {
  media: "idle",
  calendar: "idle",
  power: "idle",
  notifications: "idle",
  system: "idle",
  hud: "idle",
};

const INITIAL_RETRY_COUNTS: Record<ProviderName, number> = {
  media: 0,
  calendar: 0,
  power: 0,
  notifications: 0,
  system: 0,
  hud: 0,
};

interface ProviderStore {
  states: ProviderStateMap;
  mode: ProviderMode;
  lastSeqByProvider: Partial<Record<ProviderName, number>>;
  connectionStatus: Record<ProviderName, ProviderConnectionStatus>;
  retryCount: Record<ProviderName, number>;
  permissions: PermissionDescriptor[];
  onboardingLoaded: boolean;
  onboardingCompleted: boolean;
  icsUrls: string[];
  lastError: string | null;

  applyEnvelope: (envelope: ProviderEnvelope) => void;
  setMode: (mode: ProviderMode) => void;
  setConnectionState: (
    provider: ProviderName,
    status: ProviderConnectionStatus,
    retryCount: number,
  ) => void;
  setUnavailableTransport: (provider: ProviderName, reason: string, fixHint: string) => void;
  setPermissions: (permissions: PermissionDescriptor[]) => void;
  setOnboardingCompleted: (completed: boolean) => void;
  setIcsUrls: (urls: string[]) => void;
  setLastError: (error: string | null) => void;
  resetStore: () => void;
}

export const useProviderStore = create<ProviderStore>((set) => ({
  states: { ...INITIAL_PROVIDER_STATES },
  mode: "native",
  lastSeqByProvider: {},
  connectionStatus: { ...INITIAL_CONNECTION_STATUS },
  retryCount: { ...INITIAL_RETRY_COUNTS },
  permissions: [],
  onboardingLoaded: false,
  onboardingCompleted: false,
  icsUrls: [],
  lastError: null,

  applyEnvelope: (envelope) =>
    set((s) => {
      const { event, seq, mode } = envelope;
      const provider = event.provider;
      const nextStates: ProviderStateMap = {
        ...s.states,
        [provider]: event.state,
      };
      return {
        states: nextStates,
        mode,
        lastSeqByProvider: { ...s.lastSeqByProvider, [provider]: seq },
        connectionStatus: { ...s.connectionStatus, [provider]: "connected" },
        retryCount: { ...s.retryCount, [provider]: 0 },
      };
    }),

  setMode: (mode) => set({ mode }),

  setConnectionState: (provider, status, retryCount) =>
    set((s) => ({
      connectionStatus: { ...s.connectionStatus, [provider]: status },
      retryCount: { ...s.retryCount, [provider]: retryCount },
    })),

  setUnavailableTransport: (provider, reason, fix_hint) =>
    set((s) => ({
      states: {
        ...s.states,
        [provider]: {
          kind: "unavailable",
          reason,
          fix_hint,
          permission: null,
        },
      },
      lastError: reason,
    })),

  setPermissions: (permissions) => set({ permissions }),
  setOnboardingCompleted: (completed) =>
    set({ onboardingLoaded: true, onboardingCompleted: completed }),
  setIcsUrls: (icsUrls) => set({ icsUrls }),
  setLastError: (lastError) => set({ lastError }),

  resetStore: () =>
    set({
      states: { ...INITIAL_PROVIDER_STATES },
      mode: "native",
      lastSeqByProvider: {},
      connectionStatus: { ...INITIAL_CONNECTION_STATUS },
      retryCount: { ...INITIAL_RETRY_COUNTS },
      permissions: [],
      onboardingLoaded: false,
      onboardingCompleted: false,
      icsUrls: [],
      lastError: null,
    }),
}));
