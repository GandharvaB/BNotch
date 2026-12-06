import { invoke } from "@tauri-apps/api/core";
import { create } from "zustand";
import { simulatePipelineInBrowser, validateSafeDirectoryPath } from "../engine/pipelines";
import { isTauriRuntime } from "../lib/tauriBridge";
import type { PipelineDefinition, PipelineRunResult, TrayFileItem } from "../types/generated";

const FILES_STORAGE_KEY = "bnotch:files-tray:v1";

function persistBrowserTray(items: TrayFileItem[]): void {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(FILES_STORAGE_KEY, JSON.stringify(items));
  } catch {
    // Ignore quota errors
  }
}

interface FilesStoreState {
  items: TrayFileItem[];
  selectedIds: string[];
  copyIntoTray: boolean;
  externalDragActive: boolean;
  dropOverlayManualOpen: boolean;
  busy: boolean;
  error: string | null;
  lastPipelineResult: PipelineRunResult | null;
  hydrated: boolean;

  hydrate: () => Promise<void>;
  setCopyIntoTray: (copy: boolean) => void;
  setExternalDragActive: (active: boolean) => void;
  setDropOverlayManualOpen: (open: boolean) => void;
  clearError: () => void;
  ingestPaths: (paths: string[], overrideCopy?: boolean) => Promise<void>;
  refreshStatuses: () => Promise<void>;
  markItemStatusMock: (id: string, status: TrayFileItem["status"]) => void;
  toggleSelect: (id: string, multi: boolean) => void;
  selectAll: () => void;
  clearSelection: () => void;
  removeItem: (id: string) => Promise<void>;
  removeSelected: () => Promise<void>;
  clearAll: () => Promise<void>;
  startDragOut: (paths?: string[]) => Promise<void>;
  revealItem: (path: string) => Promise<void>;
  runPipeline: (pipeline: PipelineDefinition, paths: string[]) => Promise<PipelineRunResult | null>;
  resetMockTray: () => void;
}

export const useFilesStore = create<FilesStoreState>((set, get) => ({
  items: [],
  selectedIds: [],
  copyIntoTray: false,
  externalDragActive: false,
  dropOverlayManualOpen: false,
  busy: false,
  error: null,
  lastPipelineResult: null,
  hydrated: false,

  hydrate: async () => {
    if (get().hydrated) return;
    let items: TrayFileItem[] = [];
    if (isTauriRuntime()) {
      try {
        items = await invoke<TrayFileItem[]>("get_tray_files");
        items = await invoke<TrayFileItem[]>("refresh_tray_files", { items });
      } catch {
        items = [];
      }
    } else if (typeof localStorage !== "undefined") {
      try {
        const raw = localStorage.getItem(FILES_STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw) as unknown;
          if (Array.isArray(parsed)) items = parsed as TrayFileItem[];
        }
      } catch {
        items = [];
      }
    }
    set({ items, hydrated: true });
  },

  setCopyIntoTray: (copyIntoTray) => set({ copyIntoTray }),
  setExternalDragActive: (externalDragActive) => set({ externalDragActive }),
  setDropOverlayManualOpen: (dropOverlayManualOpen) => set({ dropOverlayManualOpen }),
  clearError: () => set({ error: null }),

  ingestPaths: async (paths, overrideCopy) => {
    if (paths.length === 0) return;
    const copy = overrideCopy ?? get().copyIntoTray;
    set({ busy: true, error: null });

    try {
      let ingested: TrayFileItem[];
      if (isTauriRuntime()) {
        ingested = await invoke<TrayFileItem[]>("ingest_dropped_paths", {
          paths,
          copyIntoTray: copy,
        });
      } else {
        const now = Date.now();
        ingested = paths.map((raw, idx) => {
          const pathErr = validateSafeDirectoryPath(raw);
          if (pathErr) throw new Error(pathErr);
          const clean = raw.trim();
          const name = clean.split(/[\\/]/).pop() || clean;
          const isDir = !name.includes(".");
          const isNet = clean.startsWith("\\\\") || clean.startsWith("/Network/");
          if (copy && isDir) {
            throw new Error(`"${name}" is a folder; folders remain references.`);
          }
          return {
            id: `tray-${now}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
            name,
            path: copy ? `/bnotch-tray/${name}` : clean,
            original_path: clean,
            is_copied: copy,
            is_dir: isDir,
            size_bytes: isDir ? 0 : 2048,
            is_network_volume: isNet,
            status: "ok",
            thumbnail_data_url: null,
            added_at_ms: now,
          };
        });
      }

      const existingPaths = new Set(get().items.map((i) => i.path));
      const merged = [...ingested.filter((item) => !existingPaths.has(item.path)), ...get().items];
      set({ items: merged, busy: false });
      if (isTauriRuntime()) {
        await invoke("save_tray_files", { items: merged });
      } else {
        persistBrowserTray(merged);
      }
    } catch (err: unknown) {
      set({
        busy: false,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  },

  refreshStatuses: async () => {
    const curr = get().items;
    if (isTauriRuntime()) {
      try {
        const refreshed = await invoke<TrayFileItem[]>("refresh_tray_files", { items: curr });
        set({ items: refreshed });
      } catch (err: unknown) {
        set({ error: err instanceof Error ? err.message : String(err) });
      }
    }
  },

  markItemStatusMock: (id, status) => {
    set((s) => {
      const next = s.items.map((item) => (item.id === id ? { ...item, status } : item));
      persistBrowserTray(next);
      return { items: next };
    });
  },

  toggleSelect: (id, multi) => {
    set((s) => {
      if (!multi) {
        return {
          selectedIds: s.selectedIds.length === 1 && s.selectedIds[0] === id ? [] : [id],
        };
      }
      const exists = s.selectedIds.includes(id);
      return {
        selectedIds: exists ? s.selectedIds.filter((x) => x !== id) : [...s.selectedIds, id],
      };
    });
  },

  selectAll: () => set((s) => ({ selectedIds: s.items.map((i) => i.id) })),
  clearSelection: () => set({ selectedIds: [] }),

  removeItem: async (id) => {
    const next = get().items.filter((i) => i.id !== id);
    set((s) => ({
      items: next,
      selectedIds: s.selectedIds.filter((x) => x !== id),
    }));
    if (isTauriRuntime()) {
      await invoke("save_tray_files", { items: next }).catch(() => {});
    } else {
      persistBrowserTray(next);
    }
  },

  removeSelected: async () => {
    const sel = new Set(get().selectedIds);
    if (sel.size === 0) return;
    const next = get().items.filter((i) => !sel.has(i.id));
    set({ items: next, selectedIds: [] });
    if (isTauriRuntime()) {
      await invoke("save_tray_files", { items: next }).catch(() => {});
    } else {
      persistBrowserTray(next);
    }
  },

  clearAll: async () => {
    set({ items: [], selectedIds: [], error: null });
    if (isTauriRuntime()) {
      await invoke("save_tray_files", { items: [] }).catch(() => {});
    } else {
      persistBrowserTray([]);
    }
  },

  startDragOut: async (overridePaths) => {
    const s = get();
    const targetPaths =
      overridePaths && overridePaths.length > 0
        ? overridePaths
        : s.items
            .filter((item) => s.selectedIds.includes(item.id) && item.status === "ok")
            .map((item) => item.path);

    if (targetPaths.length === 0) return;
    if (isTauriRuntime()) {
      await invoke("start_file_drag", { paths: targetPaths }).catch((err: unknown) => {
        set({ error: err instanceof Error ? err.message : String(err) });
      });
    }
  },

  revealItem: async (path) => {
    if (isTauriRuntime()) {
      await invoke("reveal_tray_file", { path }).catch((err: unknown) => {
        set({ error: err instanceof Error ? err.message : String(err) });
      });
    }
  },

  runPipeline: async (pipeline, paths) => {
    set({ busy: true, error: null });
    try {
      const result = isTauriRuntime()
        ? await invoke<PipelineRunResult>("execute_pipeline", { pipeline, paths })
        : simulatePipelineInBrowser(pipeline, paths);
      set({ busy: false, lastPipelineResult: result });
      return result;
    } catch (err: unknown) {
      set({
        busy: false,
        error: err instanceof Error ? err.message : String(err),
      });
      return null;
    }
  },

  resetMockTray: () => {
    if (typeof localStorage !== "undefined") {
      localStorage.removeItem(FILES_STORAGE_KEY);
    }
    set({
      items: [],
      selectedIds: [],
      copyIntoTray: false,
      externalDragActive: false,
      dropOverlayManualOpen: false,
      busy: false,
      error: null,
      lastPipelineResult: null,
      hydrated: false,
    });
  },
}));
