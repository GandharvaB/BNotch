import { create } from "zustand";
import { FALLBACK_GLASS_CAPABILITIES } from "../lib/tauriBridge";
import type { GlassCapabilities } from "../types/island";
import {
  DARK_GLASS_TOKENS,
  LIGHT_GLASS_TOKENS,
  type GlassThemeMode,
  type GlassTokens,
} from "./tokens";

export interface AccessibilityOverrides {
  reduceTransparency: boolean | null;
  increaseContrast: boolean | null;
  reduceMotion: boolean | null;
}

interface GlassStore {
  tokens: GlassTokens;
  capabilities: GlassCapabilities;
  mediaReducedTransparency: boolean;
  mediaIncreaseContrast: boolean;
  mediaReducedMotion: boolean;
  forceRefractionPreview: boolean;
  a11yOverrides: AccessibilityOverrides;

  setTheme: (theme: GlassThemeMode) => void;
  updateTokens: (partial: Partial<GlassTokens>) => void;
  resetTokens: () => void;
  setCapabilities: (caps: GlassCapabilities) => void;
  setMediaFlags: (flags: {
    reduceTransparency: boolean;
    increaseContrast: boolean;
    reduceMotion: boolean;
  }) => void;
  setForceRefractionPreview: (enabled: boolean) => void;
  setA11yOverride: (partial: Partial<AccessibilityOverrides>) => void;
}

export const useGlassStore = create<GlassStore>((set) => ({
  tokens: DARK_GLASS_TOKENS,
  capabilities: FALLBACK_GLASS_CAPABILITIES,
  mediaReducedTransparency: false,
  mediaIncreaseContrast: false,
  mediaReducedMotion: false,
  forceRefractionPreview: false,
  a11yOverrides: {
    reduceTransparency: null,
    increaseContrast: null,
    reduceMotion: null,
  },

  setTheme: (theme) =>
    set({
      tokens: theme === "dark" ? { ...DARK_GLASS_TOKENS } : { ...LIGHT_GLASS_TOKENS },
    }),

  updateTokens: (partial) =>
    set((s) => ({
      tokens: { ...s.tokens, ...partial },
    })),

  resetTokens: () =>
    set((s) => ({
      tokens: s.tokens.theme === "dark" ? { ...DARK_GLASS_TOKENS } : { ...LIGHT_GLASS_TOKENS },
    })),

  setCapabilities: (capabilities) => set({ capabilities }),

  setMediaFlags: (flags) =>
    set({
      mediaReducedTransparency: flags.reduceTransparency,
      mediaIncreaseContrast: flags.increaseContrast,
      mediaReducedMotion: flags.reduceMotion,
    }),

  setForceRefractionPreview: (forceRefractionPreview) => set({ forceRefractionPreview }),

  setA11yOverride: (partial) =>
    set((s) => ({
      a11yOverrides: { ...s.a11yOverrides, ...partial },
    })),
}));

export function useEffectiveAccessibility(): {
  reduceTransparency: boolean;
  increaseContrast: boolean;
  reduceMotion: boolean;
} {
  const capsRT = useGlassStore((s) => s.capabilities.reduce_transparency);
  const capsIC = useGlassStore((s) => s.capabilities.increase_contrast);
  const capsRM = useGlassStore((s) => s.capabilities.reduce_motion);
  const mediaRT = useGlassStore((s) => s.mediaReducedTransparency);
  const mediaIC = useGlassStore((s) => s.mediaIncreaseContrast);
  const mediaRM = useGlassStore((s) => s.mediaReducedMotion);
  const overrideRT = useGlassStore((s) => s.a11yOverrides.reduceTransparency);
  const overrideIC = useGlassStore((s) => s.a11yOverrides.increaseContrast);
  const overrideRM = useGlassStore((s) => s.a11yOverrides.reduceMotion);

  return {
    reduceTransparency: overrideRT ?? (capsRT || mediaRT),
    increaseContrast: overrideIC ?? (capsIC || mediaIC),
    reduceMotion: overrideRM ?? (capsRM || mediaRM),
  };
}
