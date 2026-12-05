export function roundedRectSvgPath(
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
): string {
  const w = Math.max(0, width);
  const h = Math.max(0, height);
  const r = Math.max(0, Math.min(radius, w / 2, h / 2));

  if (w === 0 || h === 0) {
    return "M 0 0 Z";
  }

  const x0 = round2(x);
  const y0 = round2(y);
  const x1 = round2(x + w);
  const y1 = round2(y + h);
  const rr = round2(r);

  if (rr <= 0.01) {
    return `M ${x0} ${y0} H ${x1} V ${y1} H ${x0} Z`;
  }

  return [
    `M ${round2(x0 + rr)} ${y0}`,
    `H ${round2(x1 - rr)}`,
    `A ${rr} ${rr} 0 0 1 ${x1} ${round2(y0 + rr)}`,
    `V ${round2(y1 - rr)}`,
    `A ${rr} ${rr} 0 0 1 ${round2(x1 - rr)} ${y1}`,
    `H ${round2(x0 + rr)}`,
    `A ${rr} ${rr} 0 0 1 ${x0} ${round2(y1 - rr)}`,
    `V ${round2(y0 + rr)}`,
    `A ${rr} ${rr} 0 0 1 ${round2(x0 + rr)} ${y0}`,
    "Z",
  ].join(" ");
}

/**
 * Produces an SVG `path(evenodd, ...)` string describing a hollow rounded-rect
 * rim band so the specular highlight renders purely via CSS `clip-path` with zero reflow.
 */
export function rimRingClipPath(
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
  strokeWidth: number,
): string {
  const sw = Math.max(0.5, strokeWidth);
  const outer = roundedRectSvgPath(x, y, width, height, radius);
  const inner = roundedRectSvgPath(
    x + sw,
    y + sw,
    Math.max(0, width - sw * 2),
    Math.max(0, height - sw * 2),
    Math.max(0, radius - sw),
  );
  return `path(evenodd, "${outer} ${inner}")`;
}

export function insetClipPath(
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
  stageWidth: number,
  stageHeight: number,
): string {
  const top = round2(Math.max(0, y));
  const left = round2(Math.max(0, x));
  const right = round2(Math.max(0, stageWidth - (x + width)));
  const bottom = round2(Math.max(0, stageHeight - (y + height)));
  const r = round2(Math.max(0, Math.min(radius, width / 2, height / 2)));
  return `inset(${top}px ${right}px ${bottom}px ${left}px round ${r}px)`;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}
