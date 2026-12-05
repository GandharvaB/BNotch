import { useEngineStore } from "../engine/engineStore";
import { useEffectiveAccessibility, useGlassStore } from "../glass/glassStore";
import type { LogicalRect } from "../types/island";
import "./DebugOverlay.css";

function formatRect(rect: LogicalRect | null): string {
  if (!rect) return "none";
  return `${Math.round(rect.x)}, ${Math.round(rect.y)} (${Math.round(rect.width)}x${Math.round(rect.height)})`;
}

export function DebugOverlay() {
  const layout = useEngineStore((s) => s.layout);
  const hitRect = useEngineStore((s) => s.hitRect);
  const visible = useEngineStore((s) => s.visible);
  const view = useEngineStore((s) => s.machine.view);
  const caps = useGlassStore((s) => s.capabilities);
  const a11y = useEffectiveAccessibility();

  if (!import.meta.env.DEV) {
    return null;
  }

  return (
    <div className="bnotch-debug-layer" data-testid="bnotch-debug-overlay">
      {layout.notch_rect ? (
        <div
          className="bnotch-debug-box bnotch-debug-box--notch"
          style={{
            left: `${layout.notch_rect.x}px`,
            top: `${layout.notch_rect.y}px`,
            width: `${layout.notch_rect.width}px`,
            height: `${layout.notch_rect.height}px`,
          }}
        />
      ) : null}

      {hitRect && visible ? (
        <div
          className="bnotch-debug-box bnotch-debug-box--hit"
          style={{
            left: `${hitRect.x}px`,
            top: `${hitRect.y}px`,
            width: `${hitRect.width}px`,
            height: `${hitRect.height}px`,
          }}
        />
      ) : null}

      <div className="bnotch-debug-hud">
        <div>
          <span className="bnotch-debug-label--screen">screen:</span>{" "}
          {formatRect(layout.screen_bounds)} @{layout.scale_factor}x
        </div>
        <div>
          <span className="bnotch-debug-label--notch">notch:</span> {formatRect(layout.notch_rect)}
        </div>
        <div>
          <span className="bnotch-debug-label--hit">hit:</span>{" "}
          {visible ? formatRect(hitRect) : "collapsed (click-through)"}
        </div>
        <div>
          state: {view.kind} · tier: {caps.tier}
          {caps.native ? " (native)" : ""}
          {a11y.reduceTransparency ? " [RT]" : ""}
          {a11y.increaseContrast ? " [IC]" : ""}
          {a11y.reduceMotion ? " [RM]" : ""}
        </div>
      </div>
    </div>
  );
}
