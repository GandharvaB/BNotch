export type GlassThemeMode = "dark" | "light";

export interface SpringToken {
  stiffness: number;
  damping: number;
  mass: number;
}

export interface GlassTokens {
  theme: GlassThemeMode;
  blurPx: number;
  saturationPct: number;
  tintColor: string;
  tintOpacity: number;
  specularIntensity: number;
  specularRadiusPx: number;
  rimOpacity: number;
  rimWidthPx: number;
  refractionStrength: number;
  innerShadowOpacity: number;
  idleRadiusPx: number;
  peekRadiusPx: number;
  compactRadiusPx: number;
  expandedRadiusPx: number;
  morphSpring: SpringToken;
  contentSpring: SpringToken;
  rimSpring: SpringToken;
}

export const SPRING_TOKENS = {
  morph: { stiffness: 420, damping: 32, mass: 0.85 },
  content: { stiffness: 360, damping: 28, mass: 0.8 },
  rim: { stiffness: 280, damping: 26, mass: 0.6 },
} as const;

export const DARK_GLASS_TOKENS: GlassTokens = {
  theme: "dark",
  blurPx: 24,
  saturationPct: 180,
  tintColor: "#0c1018",
  tintOpacity: 0.64,
  specularIntensity: 0.44,
  specularRadiusPx: 180,
  rimOpacity: 0.38,
  rimWidthPx: 1.5,
  refractionStrength: 18,
  innerShadowOpacity: 0.42,
  idleRadiusPx: 9999,
  peekRadiusPx: 22,
  compactRadiusPx: 20,
  expandedRadiusPx: 26,
  morphSpring: SPRING_TOKENS.morph,
  contentSpring: SPRING_TOKENS.content,
  rimSpring: SPRING_TOKENS.rim,
};

export const LIGHT_GLASS_TOKENS: GlassTokens = {
  theme: "light",
  blurPx: 22,
  saturationPct: 165,
  tintColor: "#f3f7ff",
  tintOpacity: 0.68,
  specularIntensity: 0.62,
  specularRadiusPx: 190,
  rimOpacity: 0.65,
  rimWidthPx: 1.5,
  refractionStrength: 16,
  innerShadowOpacity: 0.18,
  idleRadiusPx: 9999,
  peekRadiusPx: 22,
  compactRadiusPx: 20,
  expandedRadiusPx: 26,
  morphSpring: SPRING_TOKENS.morph,
  contentSpring: SPRING_TOKENS.content,
  rimSpring: SPRING_TOKENS.rim,
};

export function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace("#", "");
  if (clean.length !== 6) {
    return `rgba(12, 16, 24, ${alpha})`;
  }
  const r = Number.parseInt(clean.slice(0, 2), 16);
  const g = Number.parseInt(clean.slice(2, 4), 16);
  const b = Number.parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}
