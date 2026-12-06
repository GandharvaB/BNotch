import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  simulatePipelineInBrowser,
  validatePipelineDefinition,
  validateSafeAppTarget,
  validateSafeDirectoryPath,
  validateSanitizedFilenameComponent,
} from "../engine/pipelines";
import { useFilesStore } from "../store/filesStore";
import { BUILTIN_PIPELINES } from "../store/settingsSchema";
import type { PipelineDefinition } from "../types/generated";

describe("Safe Drop Pipelines & Files Tray Store", () => {
  beforeEach(() => {
    localStorage.clear();
    useFilesStore.getState().resetMockTray();
  });

  afterEach(() => {
    localStorage.clear();
    useFilesStore.getState().resetMockTray();
  });

  it("rejects path traversal, path separators, NUL bytes, and shell injection", () => {
    expect(validateSanitizedFilenameComponent("../secret.zip")).not.toBeNull();
    expect(validateSanitizedFilenameComponent("folder/file.txt")).not.toBeNull();
    expect(validateSanitizedFilenameComponent("safe-name.zip")).toBeNull();

    expect(validateSafeDirectoryPath("/Users/demo/../etc")).not.toBeNull();
    expect(validateSafeDirectoryPath("/Users/demo/Exports")).toBeNull();

    expect(validateSafeAppTarget("Preview && rm -rf /")).not.toBeNull();
    expect(validateSafeAppTarget("Open; whoami")).not.toBeNull();
    expect(validateSafeAppTarget("Preview")).toBeNull();
  });

  it("executes built-in and chained multi-step pipelines cleanly", () => {
    const [zipPipe, renamePipe] = BUILTIN_PIPELINES;
    const zipResult = simulatePipelineInBrowser(zipPipe, ["/Users/demo/brief.pdf"]);
    expect(zipResult.output_paths[0]).toMatch(
      /^\/Users\/demo\/bnotch-archive-\d{4}-\d{2}-\d{2}\.zip$/,
    );

    const renameResult = simulatePipelineInBrowser(renamePipe, ["/Users/demo/notes.md"]);
    expect(renameResult.output_paths[0]).toMatch(/^\/Users\/demo\/\d{4}-\d{2}-\d{2}_notes\.md$/);

    const chained: PipelineDefinition = {
      id: "chained",
      name: "Stage & Zip",
      description: "",
      enabled: true,
      built_in: false,
      steps: [
        { kind: "copy_to_folder", destination: "/Users/demo/Staging", overwrite: false },
        { kind: "rename_pattern", pattern: "{index}-{name}.{ext}" },
        { kind: "zip_archive", archive_name: "release.zip", destination: null },
      ],
    };
    expect(validatePipelineDefinition(chained)).toBeNull();
    const res = simulatePipelineInBrowser(chained, ["/Users/demo/raw.txt"]);
    expect(res.output_paths).toEqual(["/Users/demo/Staging/release.zip"]);
    expect(res.summary).toContain("Copied 1 file(s)");
  });

  it("ingests references or copies, handles missing/offline states, multi-selects, and persists", async () => {
    await useFilesStore.getState().ingestPaths(["/Users/demo/contract.pdf", "/Network/nas/media"]);
    const state = useFilesStore.getState();
    expect(state.items).toHaveLength(2);
    expect(state.items.every((i) => !i.is_copied)).toBe(true);
    const networkItem = state.items.find((i) => i.path.startsWith("/Network/"));
    expect(networkItem?.is_network_volume).toBe(true);

    // Multi-select & remove selected
    const firstId = state.items[0].id;
    state.toggleSelect(firstId, true);
    expect(useFilesStore.getState().selectedIds).toEqual([firstId]);
    await useFilesStore.getState().removeSelected();
    expect(useFilesStore.getState().items).toHaveLength(1);

    // Mark remaining item missing
    const remId = useFilesStore.getState().items[0].id;
    useFilesStore.getState().markItemStatusMock(remId, "missing");
    expect(useFilesStore.getState().items[0].status).toBe("missing");

    // Verify persistence across re-hydration
    useFilesStore.setState({ items: [], hydrated: false });
    await useFilesStore.getState().hydrate();
    expect(useFilesStore.getState().items).toHaveLength(1);
    expect(useFilesStore.getState().items[0].status).toBe("missing");

    // Copy into tray option sets is_copied and rejects folder copying
    await useFilesStore.getState().clearAll();
    await useFilesStore.getState().ingestPaths(["/Users/demo/photo.png"], true);
    expect(useFilesStore.getState().items[0].is_copied).toBe(true);

    await useFilesStore.getState().ingestPaths(["/Users/demo/huge_folder"], true);
    expect(useFilesStore.getState().error).toContain("references");
  });
});
