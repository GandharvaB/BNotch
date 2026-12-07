import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { App } from "../App";
import { useEngineStore } from "../engine/engineStore";
import { createInitialMachineState, DEFAULT_ENGINE_CONFIG } from "../engine/stateMachine";
import { insetClipPath, rimRingClipPath } from "../glass/clipPaths";
import { useGlassStore } from "../glass/glassStore";
import { DARK_GLASS_TOKENS } from "../glass/tokens";
import { FALLBACK_GLASS_CAPABILITIES, FALLBACK_LAYOUT } from "../lib/tauriBridge";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("App, IslandContainer & Liquid Glass", () => {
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
      displayMode: "primary",
      layout: FALLBACK_LAYOUT,
      hitRect: null,
      settingsOpen: false,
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

  it("starts as pure black idle pill, reveals glass on peek/expand, and renders Clock + Timer widgets", async () => {
    await act(async () => {
      root.render(<App />);
    });

    const pill = container.querySelector('[data-testid="bnotch-pill"]');
    const debug = container.querySelector('[data-testid="bnotch-debug-overlay"]');
    expect(pill).not.toBeNull();
    expect(debug).not.toBeNull();
    expect(pill?.getAttribute("data-state")).toBe("idle");
    expect(pill?.getAttribute("data-glass-active")).toBe("false");
    expect(container.querySelector('[data-testid="glass-layer-frost"]')).toBeNull();

    // Hover -> peek activates liquid glass layers
    await act(async () => {
      pill?.dispatchEvent(new MouseEvent("pointerover", { bubbles: true }));
    });
    expect(pill?.getAttribute("data-state")).toBe("peek");
    expect(pill?.getAttribute("data-glass-active")).toBe("true");
    expect(container.querySelector('[data-testid="glass-layer-frost"]')).not.toBeNull();

    // Click -> expanded renders Clock and Timer widgets
    await act(async () => {
      pill?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    expect(pill?.getAttribute("data-state")).toBe("expanded");
    expect(container.textContent).toContain("Clock");
    expect(container.textContent).toContain("Demo Timer");
    expect(container.textContent).toContain('Developed by "BELLI"');
  });

  it("honours Reduce Transparency by switching backdrop to solid fallback", async () => {
    useGlassStore.getState().setA11yOverride({ reduceTransparency: true });

    await act(async () => {
      root.render(<App />);
    });

    const pill = container.querySelector('[data-testid="bnotch-pill"]');
    await act(async () => {
      pill?.dispatchEvent(new MouseEvent("pointerover", { bubbles: true }));
    });

    const backdrop = container.querySelector('[data-testid="glass-layer-backdrop"]');
    expect(backdrop?.className).toContain("reduce-transparency");
  });

  it("generates valid compositor clip-path strings", () => {
    const inset = insetClipPath(100, 8, 320, 74, 22, 720, 320);
    expect(inset).toBe("inset(8px 300px 238px 100px round 22px)");

    const ring = rimRingClipPath(100, 8, 320, 74, 22, 1.5);
    expect(ring.startsWith('path(evenodd, "M ')).toBe(true);
  });

  it("exposes region landmark, aria-live announcer, and high-contrast attribute", async () => {
    useGlassStore.getState().setA11yOverride({ increaseContrast: true });

    await act(async () => {
      root.render(<App />);
    });

    const glassRoot = container.querySelector(".bnotch-glass-root");
    const pill = container.querySelector('[data-testid="bnotch-pill"]');
    const announcer = container.querySelector('[data-testid="bnotch-live-announcer"]');
    expect(glassRoot?.getAttribute("data-high-contrast")).toBe("true");
    expect(pill?.getAttribute("role")).toBe("region");
    expect(pill?.getAttribute("aria-label")).toBe("BNotch Dynamic Island");
    expect(announcer?.getAttribute("aria-live")).toBe("polite");

    await act(async () => {
      pill?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    expect(announcer?.textContent).toContain("BNotch expanded");
  });
});
