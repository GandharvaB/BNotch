export const REFRACTION_FILTER_ID = "bnotch-liquid-refraction";

export function SvgRefractionFilter({ strength, enabled }: { strength: number; enabled: boolean }) {
  if (!enabled || strength <= 0) {
    return null;
  }

  return (
    <svg
      width="0"
      height="0"
      aria-hidden="true"
      style={{ position: "absolute", width: 0, height: 0, pointerEvents: "none" }}
    >
      <defs>
        <filter
          id={REFRACTION_FILTER_ID}
          x="-5%"
          y="-5%"
          width="110%"
          height="110%"
          colorInterpolationFilters="sRGB"
        >
          <feTurbulence
            type="fractalNoise"
            baseFrequency="0.014 0.022"
            numOctaves={2}
            seed={4}
            result="noise"
          />
          <feGaussianBlur in="noise" stdDeviation={2.4} result="softMap" />
          <feDisplacementMap
            in="SourceGraphic"
            in2="softMap"
            scale={strength}
            xChannelSelector="R"
            yChannelSelector="G"
          />
        </filter>
      </defs>
    </svg>
  );
}
