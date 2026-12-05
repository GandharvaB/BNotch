import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import GlassLab from "../glass/GlassLab";
import { useEngineStore } from "../engine/engineStore";
import { createInitialMachineState, DEFAULT_ENGINE_CONFIG } from "../engine/stateMachine";
import { useGlassStore } from "../glass/glassStore";
import { DARK_GLASS_TOKENS } from "../glass/tokens";
import { FALLBACK_GLASS_CAPABILITIES, FALLBACK_LAYOUT } from "../lib/tauriBridge";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("GlassLab dev route", () => {
  let container: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    useEngineStore.setState({
      machine: createInitialMachineState(),
      engineConfig: DEFAULT_ENGINE_CONFIG,
      visible: true,
      layout: FALLBACK_LAYOUT,
    });
    useGlassStore.setState({
      tokens: DARK_GLASS_TOKENS,
      capabilities: FALLBACK_GLASS_CAPABILITIES,
      a11yOverrides: { reduceTransparency: null, increaseContrast: null, reduceMotion: null },
    });
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
  });

  it("renders token sliders, wallpaper controls, theme toggle, and gesture harness", async () => {
    await act(async () => {
      root.render(<GlassLab />);
    });

    expect(container.querySelector('[data-testid="glass-lab-page"]')).not.toBeNull();
    expect(container.textContent).toContain("BNotch Glass Lab");
    expect(container.textContent).toContain("Gesture Test Harness");

    const lightBtn = Array.from(container.querySelectorAll("button")).find(
      (b) => b.textContent === "Light Glass",
    );
    await act(async () => {
      lightBtn?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    expect(useGlassStore.getState().tokens.theme).toBe("light");

    const swipeDownBtn = Array.from(container.querySelectorAll("button")).find(
      (b) => b.textContent === "Swipe Down",
    );
    await act(async () => {
      swipeDownBtn?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    expect(useEngineStore.getState().machine.view.kind).toBe("expanded");
  });
});
