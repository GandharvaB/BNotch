import { describe, expect, it } from "vitest";
import { DEFAULT_GESTURE_CONFIG, GestureRecognizer } from "../engine/gestures";

describe("GestureRecognizer", () => {
  it("ignores gestures when not hovering", () => {
    const rec = new GestureRecognizer();
    expect(rec.handleWheel({ deltaX: 0, deltaY: 80, timestamp: 100, hovered: false })).toBeNull();

    rec.handlePointerDown({ x: 100, y: 20, timestamp: 200, hovered: false });
    expect(rec.handlePointerMove({ x: 100, y: 90, timestamp: 250, hovered: false })).toBeNull();
  });

  it("recognizes vertical and horizontal wheel swipes and coalesces within cooldown", () => {
    const rec = new GestureRecognizer();
    expect(rec.handleWheel({ deltaX: 0, deltaY: 20, timestamp: 100, hovered: true })).toBeNull();
    expect(rec.handleWheel({ deltaX: 0, deltaY: 24, timestamp: 120, hovered: true })).toBe(
      "swipeDown",
    );

    // Within 320ms cooldown: suppressed
    expect(rec.handleWheel({ deltaX: 0, deltaY: -80, timestamp: 200, hovered: true })).toBeNull();

    // After cooldown: emits swipeUp
    expect(rec.handleWheel({ deltaX: 0, deltaY: -60, timestamp: 600, hovered: true })).toBe(
      "swipeUp",
    );

    expect(rec.handleWheel({ deltaX: 50, deltaY: 0, timestamp: 1000, hovered: true })).toBe(
      "swipeLeft",
    );

    expect(rec.handleWheel({ deltaX: -50, deltaY: 0, timestamp: 1500, hovered: true })).toBe(
      "swipeRight",
    );
  });

  it("ignores trackpad pinch zoom (ctrlKey = true)", () => {
    const rec = new GestureRecognizer();
    expect(
      rec.handleWheel({ deltaX: 0, deltaY: 120, ctrlKey: true, timestamp: 100, hovered: true }),
    ).toBeNull();
  });

  it("supports inverted vertical and horizontal axes", () => {
    const rec = new GestureRecognizer();
    const cfg = {
      ...DEFAULT_GESTURE_CONFIG,
      invertVertical: true,
      invertHorizontal: true,
    };

    expect(rec.handleWheel({ deltaX: 0, deltaY: 50, timestamp: 100, hovered: true }, cfg)).toBe(
      "swipeUp",
    );
    expect(rec.handleWheel({ deltaX: 50, deltaY: 0, timestamp: 600, hovered: true }, cfg)).toBe(
      "swipeRight",
    );
  });

  it("recognizes pointer drag swipes only while hovering", () => {
    const rec = new GestureRecognizer();
    rec.handlePointerDown({ x: 200, y: 20, timestamp: 100, hovered: true });
    expect(rec.handlePointerMove({ x: 200, y: 68, timestamp: 140, hovered: true })).toBe(
      "swipeDown",
    );
    // Same gesture does not re-trigger until pointerUp
    expect(rec.handlePointerMove({ x: 200, y: 120, timestamp: 180, hovered: true })).toBeNull();
    rec.handlePointerUp();

    rec.handlePointerDown({ x: 200, y: 100, timestamp: 600, hovered: true });
    expect(rec.handlePointerMove({ x: 140, y: 102, timestamp: 650, hovered: true })).toBe(
      "swipeLeft",
    );
  });
});
