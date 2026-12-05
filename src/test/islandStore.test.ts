import { beforeEach, describe, expect, it } from "vitest";
import { rectsEqual, toLogicalHitRect } from "../lib/hitRect";
import { FALLBACK_LAYOUT } from "../lib/tauriBridge";
import { useIslandStore } from "../store/islandStore";

describe("islandStore", () => {
  beforeEach(() => {
    useIslandStore.setState({
      islandState: "idle",
      visible: true,
      hovered: false,
      displayMode: "primary",
      layout: FALLBACK_LAYOUT,
      hitRect: null,
      settingsStubNotice: false,
    });
  });

  it("transitions between idle and compact on hover", () => {
    useIslandStore.getState().setHovered(true);
    expect(useIslandStore.getState().hovered).toBe(true);
    expect(useIslandStore.getState().islandState).toBe("compact");

    useIslandStore.getState().setHovered(false);
    expect(useIslandStore.getState().hovered).toBe(false);
    expect(useIslandStore.getState().islandState).toBe("idle");
  });

  it("resets hover and state to idle when collapsed/hidden", () => {
    useIslandStore.getState().setHovered(true);
    useIslandStore.getState().setVisible(false);

    expect(useIslandStore.getState().visible).toBe(false);
    expect(useIslandStore.getState().hovered).toBe(false);
    expect(useIslandStore.getState().islandState).toBe("idle");
  });
});

describe("hitRect helpers", () => {
  it("converts positive DOMRect into rounded LogicalRect", () => {
    expect(
      toLogicalHitRect({
        left: 278.126,
        top: 8.004,
        width: 164.5,
        height: 34.0,
      }),
    ).toEqual({
      x: 278.13,
      y: 8,
      width: 164.5,
      height: 34,
    });
  });

  it("returns null for degenerate zero-area rects", () => {
    expect(toLogicalHitRect({ left: 0, top: 0, width: 0, height: 34 })).toBeNull();
    expect(toLogicalHitRect({ left: 0, top: 0, width: 100, height: 0 })).toBeNull();
  });

  it("compares rects within sub-pixel tolerance", () => {
    const a = { x: 100, y: 8, width: 164, height: 34 };
    const b = { x: 100.1, y: 8.05, width: 164.1, height: 34 };
    const c = { x: 102, y: 8, width: 164, height: 34 };
    expect(rectsEqual(a, b)).toBe(true);
    expect(rectsEqual(a, c)).toBe(false);
    expect(rectsEqual(null, null)).toBe(true);
    expect(rectsEqual(a, null)).toBe(false);
  });
});
