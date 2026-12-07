import axe from "axe-core";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { bootstrapEnginePlugins } from "../engine/engineStore";
import { useSettingsStore } from "../store/settingsStore";
import { SettingsApp } from "../windows/SettingsApp";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("Settings Window & Axe Accessibility", () => {
  let container: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;

  beforeEach(async () => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    bootstrapEnginePlugins();
    await useSettingsStore.getState().resetAll();
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
  });

  it("renders all 7 tabs with keyboard navigation and live previews", async () => {
    await act(async () => {
      root.render(<SettingsApp />);
    });

    const tabs = Array.from(container.querySelectorAll('[role="tab"]')) as HTMLButtonElement[];
    expect(tabs.map((el) => el.textContent)).toEqual([
      "General",
      "Gestures",
      "Activities",
      "Widgets",
      "Files",
      "Glass",
      "About",
    ]);

    expect(tabs[0].getAttribute("aria-selected")).toBe("true");
    expect(container.querySelector("#panel-general")?.hasAttribute("hidden")).toBe(false);
    expect(container.querySelector("#panel-gestures")?.hasAttribute("hidden")).toBe(true);

    // Keyboard ArrowRight switches tab cleanly and hides previous panel
    await act(async () => {
      tabs[0].dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
    });
    expect(tabs[1].getAttribute("aria-selected")).toBe("true");
    expect(container.querySelector("#panel-general")?.hasAttribute("hidden")).toBe(true);
    expect(container.querySelector("#panel-gestures")?.hasAttribute("hidden")).toBe(false);

    // Activities tab exposes live preview
    await act(async () => {
      tabs[2].dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    expect(container.querySelector('[data-testid="settings-activities-preview"]')).not.toBeNull();

    // Files tab lists all 3 built-in pipelines
    await act(async () => {
      tabs[4].dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    expect(container.querySelector('[data-testid="pipeline-editor-builtin-zip"]')).not.toBeNull();
    expect(
      container.querySelector('[data-testid="pipeline-editor-builtin-date-rename"]'),
    ).not.toBeNull();
    expect(
      container.querySelector('[data-testid="pipeline-editor-builtin-copy-zip"]'),
    ).not.toBeNull();

    // Glass tab exposes live glass preview
    await act(async () => {
      tabs[5].dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    expect(container.querySelector('[data-testid="settings-glass-preview"]')).not.toBeNull();

    // About tab exposes local diagnostics and update check controls
    await act(async () => {
      tabs[6].dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    expect(container.querySelector('[data-testid="about-developed-by"]')?.textContent).toBe(
      'Developed by "BELLI"',
    );
    const buttons = Array.from(container.querySelectorAll("button"));
    const updateBtn = buttons.find((b) => b.textContent?.includes("Check for Updates"));
    const diagBtn = buttons.find((b) => b.textContent?.includes("Copy Diagnostics"));
    expect(updateBtn).toBeDefined();
    expect(diagBtn).toBeDefined();

    await act(async () => {
      diagBtn?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    const diagField = container.querySelector('textarea[aria-label="Local diagnostics output"]');
    expect(diagField).not.toBeNull();
    const diagText = diagField?.textContent ?? (diagField as HTMLTextAreaElement | null)?.value;
    expect(diagText).toContain("BNotch Diagnostics Report (Local Only)");
    expect(diagText).toContain('Developed by "BELLI"');
  });

  it("passes axe-core automated accessibility audit with zero violations", async () => {
    await act(async () => {
      root.render(<SettingsApp />);
    });

    const results = await axe.run(container, {
      rules: {
        // jsdom does not paint CSS gradients for canvas contrast sampling
        "color-contrast": { enabled: false },
      },
    });
    expect(results.violations).toEqual([]);
  });
});
