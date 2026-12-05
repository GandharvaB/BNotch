import type { LogicalRect } from "../types/island";

/**
 * Normalizes a DOMRect (or plain rect) into rounded logical pixel bounds
 * suitable for IPC to Rust's `set_hit_rect`.
 */
export function toLogicalHitRect(
  rect: Pick<DOMRectReadOnly, "left" | "top" | "width" | "height">,
): LogicalRect | null {
  const width = Math.round(rect.width * 100) / 100;
  const height = Math.round(rect.height * 100) / 100;
  if (width <= 0 || height <= 0) {
    return null;
  }
  return {
    x: Math.round(rect.left * 100) / 100,
    y: Math.round(rect.top * 100) / 100,
    width,
    height,
  };
}

export function rectsEqual(a: LogicalRect | null, b: LogicalRect | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return (
    Math.abs(a.x - b.x) < 0.25 &&
    Math.abs(a.y - b.y) < 0.25 &&
    Math.abs(a.width - b.width) < 0.25 &&
    Math.abs(a.height - b.height) < 0.25
  );
}
