import { create } from "zustand";
import { FALLBACK_LAYOUT } from "../lib/tauriBridge";
import type { DisplayMode, IslandLayout, IslandState, LogicalRect } from "../types/island";

interface IslandStore {
  islandState: IslandState;
  visible: boolean;
  hovered: boolean;
  displayMode: DisplayMode;
  layout: IslandLayout;
  hitRect: LogicalRect | null;
  settingsStubNotice: boolean;
  setHovered: (hovered: boolean) => void;
  setVisible: (visible: boolean) => void;
  setDisplayMode: (mode: DisplayMode) => void;
  setLayout: (layout: IslandLayout) => void;
  setHitRect: (rect: LogicalRect | null) => void;
  triggerSettingsStubNotice: () => void;
}

export const useIslandStore = create<IslandStore>((set) => ({
  islandState: "idle",
  visible: true,
  hovered: false,
  displayMode: "primary",
  layout: FALLBACK_LAYOUT,
  hitRect: null,
  settingsStubNotice: false,

  setHovered: (hovered) =>
    set({
      hovered,
      islandState: hovered ? "compact" : "idle",
    }),

  setVisible: (visible) =>
    set((prev) => ({
      visible,
      hovered: visible ? prev.hovered : false,
      islandState: visible ? prev.islandState : "idle",
    })),

  setDisplayMode: (displayMode) => set({ displayMode }),
  setLayout: (layout) => set({ layout }),
  setHitRect: (hitRect) => set({ hitRect }),

  triggerSettingsStubNotice: () =>
    set((prev) => ({ settingsStubNotice: !prev.settingsStubNotice })),
}));
