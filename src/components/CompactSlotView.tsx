import { islandRegistry, useEngineStore } from "../engine/engineStore";

export function CompactSlotView({
  activityId,
  isPeeking,
}: {
  activityId: string | null;
  isPeeking: boolean;
}) {
  const dispatch = useEngineStore((s) => s.dispatch);
  useEngineStore((s) => s.registryRevision);

  const item = activityId ? islandRegistry.getActivity(activityId) : undefined;
  const ctx = {
    activityId: activityId ?? "peek",
    isPeeking,
    onDismiss: () => dispatch({ type: "swipeUp" }),
  };

  if (isPeeking) {
    if (item?.enabled && item.plugin.renderPeek) {
      return <div className="bnotch-peek-wrap">{item.plugin.renderPeek(ctx)}</div>;
    }
    return (
      <div className="bnotch-peek-wrap">
        <div className="bnotch-peek-row">
          <div className="bnotch-peek-meta">
            <span className="bnotch-widget-label">BNotch</span>
            <span className="bnotch-peek-subtitle">Click or swipe down to open widgets</span>
          </div>
          <span className="bnotch-peek-badge">Peek</span>
        </div>
      </div>
    );
  }

  if (!item || !item.enabled) {
    return null;
  }

  return (
    <div className="bnotch-compact-wrap" data-testid="bnotch-compact-slots">
      <div className="bnotch-compact-leading">{item.plugin.renderLeading(ctx)}</div>
      <div className="bnotch-compact-notch-spacer" aria-hidden="true" />
      <div className="bnotch-compact-trailing">{item.plugin.renderTrailing(ctx)}</div>
    </div>
  );
}
