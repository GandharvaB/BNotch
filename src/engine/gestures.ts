export type RecognizedGesture = "swipeUp" | "swipeDown" | "swipeLeft" | "swipeRight";

export interface GestureConfig {
  enabled: boolean;
  invertVertical: boolean;
  invertHorizontal: boolean;
  verticalThresholdPx: number;
  horizontalThresholdPx: number;
  cooldownMs: number;
}

export const DEFAULT_GESTURE_CONFIG: GestureConfig = {
  enabled: true,
  invertVertical: false,
  invertHorizontal: false,
  verticalThresholdPx: 36,
  horizontalThresholdPx: 36,
  cooldownMs: 320,
};

export interface WheelInput {
  deltaX: number;
  deltaY: number;
  ctrlKey?: boolean;
  timestamp: number;
  hovered: boolean;
}

export interface PointerSample {
  x: number;
  y: number;
  timestamp: number;
  hovered: boolean;
}

/**
 * Stateful gesture recognizer supporting trackpad/mouse wheel deltas and
 * pointer drag swipes. Strictly gated on `hovered === true`.
 */
export class GestureRecognizer {
  private accumX = 0;
  private accumY = 0;
  private lastWheelAt = 0;
  private lastEmitAt = -Infinity;
  private pointerStart: { x: number; y: number } | null = null;
  private pointerTriggered = false;

  reset(): void {
    this.accumX = 0;
    this.accumY = 0;
    this.pointerStart = null;
    this.pointerTriggered = false;
  }

  handleWheel(
    input: WheelInput,
    config: GestureConfig = DEFAULT_GESTURE_CONFIG,
  ): RecognizedGesture | null {
    if (!config.enabled || !input.hovered || input.ctrlKey) {
      this.accumX = 0;
      this.accumY = 0;
      return null;
    }

    if (input.timestamp - this.lastEmitAt < config.cooldownMs) {
      return null;
    }

    // Reset accumulated inertia if wheel stream paused for > 180 ms.
    if (input.timestamp - this.lastWheelAt > 180) {
      this.accumX = 0;
      this.accumY = 0;
    }
    this.lastWheelAt = input.timestamp;

    this.accumX += input.deltaX;
    this.accumY += input.deltaY;

    const absX = Math.abs(this.accumX);
    const absY = Math.abs(this.accumY);

    if (absY >= config.verticalThresholdPx && absY >= absX) {
      // Positive deltaY = natural scroll down / fingers moving up? No:
      // In DOM WheelEvent, deltaY > 0 means scrolling downward (revealing content below -> open/expand).
      const rawDown = this.accumY > 0;
      const gesture: RecognizedGesture = config.invertVertical
        ? rawDown
          ? "swipeUp"
          : "swipeDown"
        : rawDown
          ? "swipeDown"
          : "swipeUp";
      this.accumX = 0;
      this.accumY = 0;
      this.lastEmitAt = input.timestamp;
      return gesture;
    }

    if (absX >= config.horizontalThresholdPx && absX > absY) {
      const rawLeft = this.accumX > 0;
      const gesture: RecognizedGesture = config.invertHorizontal
        ? rawLeft
          ? "swipeRight"
          : "swipeLeft"
        : rawLeft
          ? "swipeLeft"
          : "swipeRight";
      this.accumX = 0;
      this.accumY = 0;
      this.lastEmitAt = input.timestamp;
      return gesture;
    }

    return null;
  }

  handlePointerDown(sample: PointerSample, config: GestureConfig = DEFAULT_GESTURE_CONFIG): void {
    if (!config.enabled || !sample.hovered) {
      this.pointerStart = null;
      this.pointerTriggered = false;
      return;
    }
    this.pointerStart = { x: sample.x, y: sample.y };
    this.pointerTriggered = false;
  }

  handlePointerMove(
    sample: PointerSample,
    config: GestureConfig = DEFAULT_GESTURE_CONFIG,
  ): RecognizedGesture | null {
    if (!config.enabled || !sample.hovered || !this.pointerStart || this.pointerTriggered) {
      return null;
    }
    if (sample.timestamp - this.lastEmitAt < config.cooldownMs) {
      return null;
    }

    const dx = sample.x - this.pointerStart.x;
    const dy = sample.y - this.pointerStart.y;
    const absX = Math.abs(dx);
    const absY = Math.abs(dy);

    if (absY >= config.verticalThresholdPx && absY >= absX) {
      // Dragging downward (dy > 0) opens (`swipeDown`), dragging upward (dy < 0) closes (`swipeUp`).
      const rawDown = dy > 0;
      const gesture: RecognizedGesture = config.invertVertical
        ? rawDown
          ? "swipeUp"
          : "swipeDown"
        : rawDown
          ? "swipeDown"
          : "swipeUp";
      this.pointerTriggered = true;
      this.lastEmitAt = sample.timestamp;
      return gesture;
    }

    if (absX >= config.horizontalThresholdPx && absX > absY) {
      const rawLeft = dx < 0;
      const gesture: RecognizedGesture = config.invertHorizontal
        ? rawLeft
          ? "swipeRight"
          : "swipeLeft"
        : rawLeft
          ? "swipeLeft"
          : "swipeRight";
      this.pointerTriggered = true;
      this.lastEmitAt = sample.timestamp;
      return gesture;
    }

    return null;
  }

  handlePointerUp(): void {
    this.pointerStart = null;
    this.pointerTriggered = false;
  }
}
