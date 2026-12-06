import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import type { WidgetRenderContext } from "../../engine/registry";
import { useNotesTodosStore } from "../../store/notesTodosStore";

export function TodosWidget({ ctx }: { ctx: WidgetRenderContext }) {
  const { t } = useTranslation();
  const [draft, setDraft] = useState("");
  const todos = useNotesTodosStore((s) => s.todos);
  const hydrate = useNotesTodosStore((s) => s.hydrate);
  const addTodo = useNotesTodosStore((s) => s.addTodo);
  const toggleTodo = useNotesTodosStore((s) => s.toggleTodo);
  const deleteTodo = useNotesTodosStore((s) => s.deleteTodo);

  useEffect(() => {
    void hydrate();
  }, [hydrate]);

  const remaining = todos.filter((item) => !item.done).length;

  const submitDraft = () => {
    if (!draft.trim()) return;
    addTodo(draft);
    setDraft("");
  };

  return (
    <div className="bnotch-widget-card" data-testid="todos-widget-card">
      <div className="bnotch-widget-header">
        <span className="bnotch-widget-label">{t("widgets.todos.title")}</span>
        <span className="bnotch-peek-badge">{remaining}</span>
      </div>

      <div className="bnotch-todo-compose">
        <input
          type="text"
          className="bnotch-timer-input"
          aria-label={t("widgets.todos.placeholder")}
          placeholder={t("widgets.todos.placeholder")}
          value={draft}
          onFocus={() => ctx.setTypingLock(true)}
          onBlur={() => ctx.setTypingLock(false)}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              submitDraft();
            }
          }}
        />
        <button
          type="button"
          className="bnotch-chip-btn bnotch-chip-btn--primary"
          onClick={submitDraft}
        >
          {t("common.add")}
        </button>
      </div>

      <div className="bnotch-todo-list">
        {todos.length === 0 ? (
          <div className="bnotch-peek-subtitle">{t("widgets.todos.empty")}</div>
        ) : (
          todos.map((item) => (
            <div key={item.id} className="bnotch-todo-row" data-testid="todo-item-row">
              <label className="bnotch-toggle-label bnotch-todo-check-label">
                <input type="checkbox" checked={item.done} onChange={() => toggleTodo(item.id)} />
                <span
                  className={item.done ? "bnotch-todo-done bnotch-truncate" : "bnotch-truncate"}
                >
                  {item.text}
                </span>
              </label>
              <button
                type="button"
                className="bnotch-chip-btn"
                aria-label={`${t("common.delete")} ${item.text}`}
                onClick={() => deleteTodo(item.id)}
              >
                ×
              </button>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

export default TodosWidget;
