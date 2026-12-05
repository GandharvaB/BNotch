import type {
  CalendarEvent,
  CalendarInfo,
  CalendarSnapshot,
  HudSnapshot,
  MediaControlCommand,
  MediaSnapshot,
  MockDriverAction,
  NotificationItem,
  NotificationSnapshot,
  PermissionDescriptor,
  PermissionKind,
  PermissionState,
  PowerSnapshot,
  ProviderEnvelope,
  ProviderEvent,
  ProviderName,
  ProviderState,
  SystemSnapshot,
} from "../types/generated";

interface MockTrack {
  id: string;
  title: string;
  artist: string;
  album: string;
  durationSec: number;
  dominantColor: string;
  accentColor: string;
  sourceApp: string;
}

function makeArtworkSvgDataUrl(primary: string, accent: string, monogram: string): string {
  const safeMono = monogram.replace(/[^A-Za-z0-9]/g, "").slice(0, 2) || "BN";
  const svg = [
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">',
    `<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">`,
    `<stop offset="0%" stop-color="${primary}"/>`,
    `<stop offset="100%" stop-color="${accent}"/>`,
    "</linearGradient></defs>",
    '<rect width="64" height="64" rx="14" fill="url(#g)"/>',
    '<circle cx="48" cy="18" r="10" fill="rgba(255,255,255,0.22)"/>',
    `<text x="32" y="40" text-anchor="middle" font-family="system-ui,sans-serif" font-size="22" font-weight="700" fill="#ffffff">${safeMono}</text>`,
    "</svg>",
  ].join("");
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

const DEFAULT_TRACKS: MockTrack[] = [
  {
    id: "mock-track-1",
    title: "Glass Horizon",
    artist: "Kaito Waves",
    album: "Refraction",
    durationSec: 214,
    dominantColor: "#1e3a5f",
    accentColor: "#5eead4",
    sourceApp: "Music",
  },
  {
    id: "mock-track-2",
    title: "Midnight Notch",
    artist: "Aurora Synth",
    album: "Silicon Nights",
    durationSec: 186,
    dominantColor: "#4c1d95",
    accentColor: "#f472b6",
    sourceApp: "Spotify",
  },
  {
    id: "mock-track-3",
    title: "Parallax Signal",
    artist: "Cinder Trio",
    album: "Telemetry",
    durationSec: 242,
    dominantColor: "#064e3b",
    accentColor: "#34d399",
    sourceApp: "Music",
  },
];

const DEFAULT_CALENDARS: CalendarInfo[] = [
  {
    id: "mock-cal-work",
    title: "Engineering",
    color: "#38bdf8",
    source: "mock",
  },
];

function createDefaultEvents(nowMs: number): CalendarEvent[] {
  return [
    {
      id: "mock-evt-1",
      calendar_id: "mock-cal-work",
      calendar_name: "Engineering",
      title: "Architecture Review",
      start_ms: nowMs + 40 * 60 * 1000,
      end_ms: nowMs + 70 * 60 * 1000,
      all_day: false,
      location: "Studio 2",
      url: null,
      color: "#38bdf8",
      is_live: false,
      starts_soon: false,
    },
  ];
}

function createDefaultNotifications(nowMs: number): NotificationItem[] {
  return [
    {
      id: "mock-notif-1",
      app_name: "Mail",
      title: "Build Passed",
      body: "Prompt 3 checks succeeded on windows-latest.",
      timestamp_ms: nowMs - 45_000,
    },
  ];
}

export type MockEnvelopeListener = (envelope: ProviderEnvelope) => void;

export class MockDriverController {
  private seq = 1;
  private listeners = new Set<MockEnvelopeListener>();

  private tracks: MockTrack[] = DEFAULT_TRACKS.map((t) => ({ ...t }));
  private trackIndex = 0;
  private isPlaying = false;
  private positionSec = 42;

  private enabled: Record<ProviderName, boolean> = {
    media: true,
    calendar: false,
    power: true,
    notifications: false,
    system: true,
    hud: false,
  };

  private permissions: Record<PermissionKind, PermissionState> = {
    calendar: "not_determined",
    notifications: "not_determined",
    accessibility: "not_determined",
  };

  private notificationsSupported = false;
  private onboardingCompleted = false;
  private icsUrls: string[] = [];

  private calendars: CalendarInfo[] = DEFAULT_CALENDARS.map((c) => ({ ...c }));
  private events: CalendarEvent[] = createDefaultEvents(Date.now());

  private power: PowerSnapshot = {
    has_battery: true,
    battery_percent: 82,
    is_charging: false,
    on_ac_power: false,
    time_remaining_min: 245,
  };

  private notifications: NotificationItem[] = createDefaultNotifications(Date.now());

  private system: SystemSnapshot = {
    active_display_id: "mock-display-1",
    display_count: 1,
    is_fullscreen_app: false,
    frontmost_app: "BNotch",
    is_awake: true,
  };

  private hud: HudSnapshot = {
    available: true,
    stub_only: true,
    kind: "volume",
    level: 0.65,
    muted: false,
  };

  reset(options?: { onboardingCompleted?: boolean; notificationsSupported?: boolean }): void {
    this.seq = 1;
    this.tracks = DEFAULT_TRACKS.map((t) => ({ ...t }));
    this.trackIndex = 0;
    this.isPlaying = false;
    this.positionSec = 42;
    this.enabled = {
      media: true,
      calendar: false,
      power: true,
      notifications: false,
      system: true,
      hud: false,
    };
    this.permissions = {
      calendar: "not_determined",
      notifications: "not_determined",
      accessibility: "not_determined",
    };
    this.notificationsSupported = options?.notificationsSupported ?? false;
    this.onboardingCompleted = options?.onboardingCompleted ?? false;
    this.icsUrls = [];
    this.calendars = DEFAULT_CALENDARS.map((c) => ({ ...c }));
    this.events = createDefaultEvents(Date.now());
    this.power = {
      has_battery: true,
      battery_percent: 82,
      is_charging: false,
      on_ac_power: false,
      time_remaining_min: 245,
    };
    this.notifications = createDefaultNotifications(Date.now());
    this.system = {
      active_display_id: "mock-display-1",
      display_count: 1,
      is_fullscreen_app: false,
      frontmost_app: "BNotch",
      is_awake: true,
    };
    this.hud = {
      available: true,
      stub_only: true,
      kind: "volume",
      level: 0.65,
      muted: false,
    };
    this.broadcastAll();
  }

  subscribe(listener: MockEnvelopeListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(event: ProviderEvent): ProviderEnvelope {
    const envelope: ProviderEnvelope = {
      event,
      seq: this.seq++,
      timestamp_ms: Date.now(),
      mode: "mock",
    };
    for (const listener of this.listeners) {
      listener(envelope);
    }
    return envelope;
  }

  private broadcastAll(): void {
    const names: ProviderName[] = ["media", "calendar", "power", "notifications", "system", "hud"];
    for (const name of names) {
      this.emit(this.buildEvent(name));
    }
  }

  private buildMediaSnapshot(): MediaSnapshot {
    const track = this.tracks[this.trackIndex] ?? this.tracks[0];
    return {
      track_id: track.id,
      title: track.title,
      artist: track.artist,
      album: track.album,
      artwork_data_url: makeArtworkSvgDataUrl(track.dominantColor, track.accentColor, track.title),
      dominant_color: track.dominantColor,
      accent_color: track.accentColor,
      duration_sec: track.durationSec,
      position_sec: this.positionSec,
      is_playing: this.isPlaying,
      source_app: track.sourceApp,
      can_play_pause: true,
      can_next: true,
      can_previous: true,
      can_seek: true,
    };
  }

  private buildCalendarSnapshot(): CalendarSnapshot {
    const icsEvents: CalendarEvent[] = this.icsUrls.map((url, idx) => ({
      id: `mock-ics-evt-${idx}`,
      calendar_id: `ics:${url}`,
      calendar_name: "Subscribed ICS",
      title: `ICS Feed Event (${idx + 1})`,
      start_ms: Date.now() + 25 * 60 * 1000,
      end_ms: Date.now() + 55 * 60 * 1000,
      all_day: false,
      location: url,
      url,
      color: "#a78bfa",
      is_live: false,
      starts_soon: false,
    }));
    const icsCals: CalendarInfo[] = this.icsUrls.map((url, idx) => ({
      id: `ics:${url}`,
      title: `ICS Feed ${idx + 1}`,
      color: "#a78bfa",
      source: "ics",
    }));

    return {
      calendars: [...this.calendars, ...icsCals],
      events: [...this.events, ...icsEvents],
    };
  }

  private buildEvent(provider: ProviderName): ProviderEvent {
    switch (provider) {
      case "media": {
        const state: ProviderState<MediaSnapshot> = this.enabled.media
          ? { kind: "ready", data: this.buildMediaSnapshot() }
          : { kind: "disabled" };
        return { provider: "media", state };
      }

      case "calendar": {
        if (!this.enabled.calendar) {
          return { provider: "calendar", state: { kind: "disabled" } };
        }
        if (this.permissions.calendar !== "granted" && this.icsUrls.length === 0) {
          return {
            provider: "calendar",
            state: {
              kind: "unavailable",
              reason:
                this.permissions.calendar === "denied"
                  ? "Calendar permission was denied."
                  : "Calendar access has not been granted yet.",
              fix_hint: "Grant Calendar access or add an ICS feed URL in Settings.",
              permission: "calendar",
            },
          };
        }
        return {
          provider: "calendar",
          state: { kind: "ready", data: this.buildCalendarSnapshot() },
        };
      }

      case "power": {
        const state: ProviderState<PowerSnapshot> = this.enabled.power
          ? { kind: "ready", data: { ...this.power } }
          : { kind: "disabled" };
        return { provider: "power", state };
      }

      case "notifications": {
        if (!this.notificationsSupported) {
          return {
            provider: "notifications",
            state: {
              kind: "unsupported",
              reason: "Live system notification mirroring is supported on Windows 11 only.",
            },
          };
        }
        if (!this.enabled.notifications) {
          return { provider: "notifications", state: { kind: "disabled" } };
        }
        if (this.permissions.notifications !== "granted") {
          return {
            provider: "notifications",
            state: {
              kind: "unavailable",
              reason: "Windows notification listener access has not been granted.",
              fix_hint: "Grant Notification Access or open Windows Privacy settings.",
              permission: "notifications",
            },
          };
        }
        const data: NotificationSnapshot = { items: [...this.notifications] };
        return { provider: "notifications", state: { kind: "ready", data } };
      }

      case "system": {
        const state: ProviderState<SystemSnapshot> = this.enabled.system
          ? { kind: "ready", data: { ...this.system } }
          : { kind: "disabled" };
        return { provider: "system", state };
      }

      case "hud": {
        if (!this.enabled.hud) {
          return { provider: "hud", state: { kind: "disabled" } };
        }
        if (this.permissions.accessibility !== "granted") {
          return {
            provider: "hud",
            state: {
              kind: "unavailable",
              reason: "Accessibility permission is required for volume/brightness HUD capture.",
              fix_hint: "Grant Accessibility access in macOS Privacy & Security.",
              permission: "accessibility",
            },
          };
        }
        return { provider: "hud", state: { kind: "ready", data: { ...this.hud } } };
      }
    }
  }

  getSnapshot(provider: ProviderName): ProviderEnvelope {
    return {
      event: this.buildEvent(provider),
      seq: this.seq++,
      timestamp_ms: Date.now(),
      mode: "mock",
    };
  }

  setProviderEnabled(provider: ProviderName, enabled: boolean): ProviderEnvelope {
    this.enabled[provider] = enabled;
    return this.emit(this.buildEvent(provider));
  }

  mediaControl(command: MediaControlCommand): void {
    switch (command.action) {
      case "play":
        this.isPlaying = true;
        break;
      case "pause":
        this.isPlaying = false;
        break;
      case "next":
        this.trackIndex = (this.trackIndex + 1) % this.tracks.length;
        this.positionSec = 0;
        this.isPlaying = true;
        break;
      case "previous":
        this.trackIndex = (this.trackIndex - 1 + this.tracks.length) % this.tracks.length;
        this.positionSec = 0;
        this.isPlaying = true;
        break;
      case "seek": {
        const duration = this.tracks[this.trackIndex]?.durationSec ?? 0;
        this.positionSec = Math.max(0, Math.min(command.position_sec, duration));
        break;
      }
    }
    this.emit(this.buildEvent("media"));
  }

  advancePlayback(seconds: number): void {
    if (!this.isPlaying) return;
    const duration = this.tracks[this.trackIndex]?.durationSec ?? 0;
    this.positionSec = Math.min(duration, Math.max(0, this.positionSec + seconds));
    this.emit(this.buildEvent("media"));
  }

  getPermissions(): PermissionDescriptor[] {
    return [
      {
        kind: "calendar",
        state: this.permissions.calendar,
        title: "Calendar Access",
        reason: "Show upcoming meetings and countdowns around the notch.",
        fix_hint: "Open Privacy & Security -> Calendars and enable BNotch.",
        supported_on_current_os: true,
      },
      {
        kind: "notifications",
        state: this.notificationsSupported ? this.permissions.notifications : "unsupported",
        title: "Notification Access (Windows)",
        reason: "Display recent system notifications inside the expanded island.",
        fix_hint: "Open Windows Privacy -> Notifications and allow BNotch.",
        supported_on_current_os: this.notificationsSupported,
      },
      {
        kind: "accessibility",
        state: this.permissions.accessibility,
        title: "Accessibility (Stretch HUD)",
        reason: "Optional volume and brightness HUD replacement on macOS.",
        fix_hint: "Open System Settings -> Privacy & Security -> Accessibility and allow BNotch.",
        supported_on_current_os: true,
      },
    ];
  }

  requestPermission(kind: PermissionKind): PermissionState {
    if (kind === "notifications" && !this.notificationsSupported) {
      return "unsupported";
    }
    this.permissions[kind] = "granted";
    this.broadcastAffectedByPermission(kind);
    return "granted";
  }

  setPermission(kind: PermissionKind, state: PermissionState): void {
    this.permissions[kind] = state;
    this.broadcastAffectedByPermission(kind);
  }

  private broadcastAffectedByPermission(kind: PermissionKind): void {
    if (kind === "calendar") {
      this.emit(this.buildEvent("calendar"));
    } else if (kind === "notifications") {
      this.emit(this.buildEvent("notifications"));
    } else if (kind === "accessibility") {
      this.emit(this.buildEvent("hud"));
    }
  }

  setNotificationsSupported(supported: boolean): void {
    this.notificationsSupported = supported;
    this.emit(this.buildEvent("notifications"));
  }

  getOnboardingCompleted(): boolean {
    return this.onboardingCompleted;
  }

  setOnboardingCompleted(completed: boolean): void {
    this.onboardingCompleted = completed;
  }

  getCalendarIcsUrls(): string[] {
    return [...this.icsUrls];
  }

  addCalendarIcsUrl(url: string): string[] {
    const trimmed = url.trim();
    if (!trimmed.startsWith("http://") && !trimmed.startsWith("https://")) {
      throw new Error("ICS subscription URL must begin with http:// or https://");
    }
    if (!this.icsUrls.includes(trimmed)) {
      this.icsUrls = [...this.icsUrls, trimmed];
    }
    if (this.enabled.calendar) {
      this.emit(this.buildEvent("calendar"));
    }
    return [...this.icsUrls];
  }

  removeCalendarIcsUrl(url: string): string[] {
    this.icsUrls = this.icsUrls.filter((u) => u !== url);
    if (this.enabled.calendar) {
      this.emit(this.buildEvent("calendar"));
    }
    return [...this.icsUrls];
  }

  dispatchAction(action: MockDriverAction): void {
    switch (action.command) {
      case "mediaTogglePlay":
        this.enabled.media = true;
        this.isPlaying = !this.isPlaying;
        this.emit(this.buildEvent("media"));
        break;
      case "mediaNextTrack":
        this.enabled.media = true;
        this.mediaControl({ action: "next" });
        break;
      case "mediaPrevTrack":
        this.enabled.media = true;
        this.mediaControl({ action: "previous" });
        break;
      case "mediaSetTrack": {
        this.enabled.media = true;
        const current = this.tracks[this.trackIndex] ?? this.tracks[0];
        this.tracks[this.trackIndex] = {
          ...current,
          id: `custom:${action.title}:${action.artist}`,
          title: action.title,
          artist: action.artist,
          album: action.album,
        };
        this.isPlaying = action.is_playing;
        this.emit(this.buildEvent("media"));
        break;
      }
      case "calendarTriggerSoon": {
        this.enabled.calendar = true;
        if (this.permissions.calendar === "not_determined") {
          this.permissions.calendar = "granted";
        }
        const now = Date.now();
        const start = now + action.minutes_from_now * 60 * 1000;
        const evt: CalendarEvent = {
          id: `mock-evt-soon-${now}-${Math.random().toString(36).slice(2, 6)}`,
          calendar_id: "mock-cal-work",
          calendar_name: "Engineering",
          title: action.title,
          start_ms: start,
          end_ms: start + 30 * 60 * 1000,
          all_day: false,
          location: "Mock Room",
          url: null,
          color: "#38bdf8",
          is_live: action.minutes_from_now <= 0,
          starts_soon: action.minutes_from_now > 0 && action.minutes_from_now <= 15,
        };
        this.events = [evt, ...this.events.slice(0, 4)];
        this.emit(this.buildEvent("calendar"));
        break;
      }
      case "powerSetPlugged":
        this.enabled.power = true;
        this.power = {
          ...this.power,
          on_ac_power: action.on_ac_power,
          is_charging: action.on_ac_power,
          battery_percent: action.battery_percent,
        };
        this.emit(this.buildEvent("power"));
        break;
      case "systemSetFullscreen":
        this.enabled.system = true;
        this.system = {
          ...this.system,
          is_fullscreen_app: action.is_fullscreen,
          frontmost_app: action.frontmost_app,
        };
        this.emit(this.buildEvent("system"));
        break;
      case "hudEmitStub":
        this.enabled.hud = true;
        if (this.permissions.accessibility === "not_determined") {
          this.permissions.accessibility = "granted";
        }
        this.hud = {
          available: true,
          stub_only: true,
          kind: action.kind,
          level: Math.max(0, Math.min(1, action.level)),
          muted: action.muted,
        };
        this.emit(this.buildEvent("hud"));
        break;
    }
  }
}

export const mockDriver = new MockDriverController();
