import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { App } from "../App";
import { FALLBACK_LAYOUT } from "../lib/tauriBridge";
import { useIslandStore } from "../store/islandStore";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("App & IslandShell stub", () => {
  let container: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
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

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
  });

  it("renders idle pill and dev debug overlay, and expands on hover", async () => {
    await act(async () => {
      root.render(<App />);
    });

    const pill = container.querySelector('[data-testid="bnotch-pill"]');
    const debug = container.querySelector('[data-testid="bnotch-debug-overlay"]');
    expect(pill).not.toBeNull();
    expect(debug).not.toBeNull();
    expect(pill?.getAttribute("data-hovered")).toBe("false");
    expect(debug?.textContent).toContain("screen:");
    expect(debug?.textContent).toContain("notch:");
    expect(debug?.textContent).toContain("hit:");

    await act(async () => {
      pill?.dispatchEvent(new MouseEvent("pointerover", { bubbles: true }));
    });

    expect(pill?.getAttribute("data-hovered")).toBe("true");
    expect(pill?.textContent).toContain("BNotch Shell");

    await act(async () => {
      pill?.dispatchEvent(new MouseEvent("pointerout", { bubbles: true }));
    });

    expect(pill?.getAttribute("data-hovered")).toBe("false");
  });
});
