import { create } from "zustand";
import { LazyStore } from "@tauri-apps/plugin-store";
import { isTauriRuntime } from "../lib/tauriBridge";

export interface TodoItem {
  id: string;
  text: string;
  done: boolean;
  createdAtMs: number;
}

const NOTES_STORAGE_KEY = "bnotch:notes:v1";
const TODOS_STORAGE_KEY = "bnotch:todos:v1";

interface NotesTodosPayload {
  notesText: string;
  notesMode: "plain" | "markdown";
  todos: TodoItem[];
}

let persistTimer: ReturnType<typeof setTimeout> | null = null;

async function persistPayload(payload: NotesTodosPayload): Promise<void> {
  if (isTauriRuntime()) {
    try {
      const store = new LazyStore("settings.json");
      await store.set("quick_notes", { text: payload.notesText, mode: payload.notesMode });
      await store.set("quick_todos", payload.todos);
      await store.save();
    } catch {
      // Ignore storage write errors in restricted runtimes
    }
    return;
  }

  if (typeof localStorage !== "undefined") {
    try {
      localStorage.setItem(
        NOTES_STORAGE_KEY,
        JSON.stringify({ text: payload.notesText, mode: payload.notesMode }),
      );
      localStorage.setItem(TODOS_STORAGE_KEY, JSON.stringify(payload.todos));
    } catch {
      // Ignore quota errors
    }
  }
}

function schedulePersist(getState: () => NotesTodosStore): void {
  if (persistTimer !== null) {
    clearTimeout(persistTimer);
  }
  persistTimer = setTimeout(() => {
    persistTimer = null;
    const s = getState();
    void persistPayload({
      notesText: s.notesText,
      notesMode: s.notesMode,
      todos: s.todos,
    });
    s.markSaved();
  }, 350);
}

interface NotesTodosStore {
  notesText: string;
  notesMode: "plain" | "markdown";
  lastSavedAtMs: number | null;
  dirty: boolean;
  todos: TodoItem[];
  hydrated: boolean;

  hydrate: () => Promise<void>;
  setNotesText: (text: string) => void;
  setNotesMode: (mode: "plain" | "markdown") => void;
  markSaved: () => void;
  addTodo: (text: string) => void;
  toggleTodo: (id: string) => void;
  deleteTodo: (id: string) => void;
  clearCompletedTodos: () => void;
  resetAll: () => void;
}

export const useNotesTodosStore = create<NotesTodosStore>((set, get) => ({
  notesText: "",
  notesMode: "markdown",
  lastSavedAtMs: null,
  dirty: false,
  todos: [],
  hydrated: false,

  hydrate: async () => {
    if (get().hydrated) return;
    let notesText = "";
    let notesMode: "plain" | "markdown" = "markdown";
    let todos: TodoItem[] = [];

    if (isTauriRuntime()) {
      try {
        const store = new LazyStore("settings.json");
        const savedNotes = await store.get<{ text?: string; mode?: string }>("quick_notes");
        const savedTodos = await store.get<TodoItem[]>("quick_todos");
        if (savedNotes?.text) notesText = savedNotes.text;
        if (savedNotes?.mode === "plain") notesMode = "plain";
        if (Array.isArray(savedTodos)) todos = savedTodos;
      } catch {
        // Fallback defaults
      }
    } else if (typeof localStorage !== "undefined") {
      try {
        const rawN = localStorage.getItem(NOTES_STORAGE_KEY);
        if (rawN) {
          const parsed = JSON.parse(rawN) as { text?: string; mode?: string };
          if (typeof parsed.text === "string") notesText = parsed.text;
          if (parsed.mode === "plain") notesMode = "plain";
        }
        const rawT = localStorage.getItem(TODOS_STORAGE_KEY);
        if (rawT) {
          const parsed = JSON.parse(rawT) as unknown;
          if (Array.isArray(parsed)) {
            todos = parsed.filter(
              (t): t is TodoItem =>
                typeof t === "object" &&
                t !== null &&
                typeof (t as TodoItem).id === "string" &&
                typeof (t as TodoItem).text === "string",
            );
          }
        }
      } catch {
        // Ignore malformed cache
      }
    }

    set({ notesText, notesMode, todos, hydrated: true, dirty: false });
  },

  setNotesText: (notesText) => {
    set({ notesText, dirty: true });
    schedulePersist(get);
  },

  setNotesMode: (notesMode) => {
    set({ notesMode, dirty: true });
    schedulePersist(get);
  },

  markSaved: () => set({ dirty: false, lastSavedAtMs: Date.now() }),

  addTodo: (raw) => {
    const text = raw.trim();
    if (!text) return;
    const item: TodoItem = {
      id: `todo-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      text,
      done: false,
      createdAtMs: Date.now(),
    };
    set((s) => ({ todos: [item, ...s.todos] }));
    void persistPayload({
      notesText: get().notesText,
      notesMode: get().notesMode,
      todos: get().todos,
    });
  },

  toggleTodo: (id) => {
    set((s) => ({
      todos: s.todos.map((t) => (t.id === id ? { ...t, done: !t.done } : t)),
    }));
    void persistPayload({
      notesText: get().notesText,
      notesMode: get().notesMode,
      todos: get().todos,
    });
  },

  deleteTodo: (id) => {
    set((s) => ({ todos: s.todos.filter((t) => t.id !== id) }));
    void persistPayload({
      notesText: get().notesText,
      notesMode: get().notesMode,
      todos: get().todos,
    });
  },

  clearCompletedTodos: () => {
    set((s) => ({ todos: s.todos.filter((t) => !t.done) }));
    void persistPayload({
      notesText: get().notesText,
      notesMode: get().notesMode,
      todos: get().todos,
    });
  },

  resetAll: () => {
    if (persistTimer !== null) {
      clearTimeout(persistTimer);
      persistTimer = null;
    }
    set({ notesText: "", notesMode: "markdown", todos: [], dirty: false, lastSavedAtMs: null });
    void persistPayload({ notesText: "", notesMode: "markdown", todos: [] });
  },
}));
