import { Fragment, useEffect, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { WidgetRenderContext } from "../../engine/registry";
import { useNotesTodosStore } from "../../store/notesTodosStore";

function renderInlineMarkdown(line: string): ReactNode[] {
  const tokens = line.split(/(\*\*[^*]+\*\*|`[^`]+`|\*[^*]+\*)/g);
  return tokens.map((tok, i) => {
    if (tok.startsWith("**") && tok.endsWith("**") && tok.length > 4) {
      return <strong key={i}>{tok.slice(2, -2)}</strong>;
    }
    if (tok.startsWith("`") && tok.endsWith("`") && tok.length > 2) {
      return (
        <code key={i} className="bnotch-md-code">
          {tok.slice(1, -1)}
        </code>
      );
    }
    if (tok.startsWith("*") && tok.endsWith("*") && tok.length > 2) {
      return <em key={i}>{tok.slice(1, -1)}</em>;
    }
    return <Fragment key={i}>{tok}</Fragment>;
  });
}

function SafeMarkdownPreview({ source }: { source: string }) {
  const lines = source.split("\n");
  if (!source.trim()) {
    return <div className="bnotch-peek-subtitle">Empty note</div>;
  }

  return (
    <div className="bnotch-md-preview" data-testid="notes-markdown-preview">
      {lines.map((rawLine, idx) => {
        const trimmed = rawLine.trim();
        if (!trimmed) {
          return <div key={idx} className="bnotch-md-spacer" />;
        }
        if (trimmed.startsWith("## ")) {
          return (
            <div key={idx} className="bnotch-md-h2">
              {renderInlineMarkdown(trimmed.slice(3))}
            </div>
          );
        }
        if (trimmed.startsWith("# ")) {
          return (
            <div key={idx} className="bnotch-md-h1">
              {renderInlineMarkdown(trimmed.slice(2))}
            </div>
          );
        }
        if (trimmed.startsWith("- ") || trimmed.startsWith("* ")) {
          return (
            <div key={idx} className="bnotch-md-li">
              • {renderInlineMarkdown(trimmed.slice(2))}
            </div>
          );
        }
        return (
          <p key={idx} className="bnotch-md-p">
            {renderInlineMarkdown(rawLine)}
          </p>
        );
      })}
    </div>
  );
}

export function NotesWidget({ ctx }: { ctx: WidgetRenderContext }) {
  const { t } = useTranslation();
  const notesText = useNotesTodosStore((s) => s.notesText);
  const notesMode = useNotesTodosStore((s) => s.notesMode);
  const dirty = useNotesTodosStore((s) => s.dirty);
  const lastSavedAtMs = useNotesTodosStore((s) => s.lastSavedAtMs);
  const hydrate = useNotesTodosStore((s) => s.hydrate);
  const setNotesText = useNotesTodosStore((s) => s.setNotesText);
  const setNotesMode = useNotesTodosStore((s) => s.setNotesMode);

  useEffect(() => {
    void hydrate();
  }, [hydrate]);

  const showPreview = notesMode === "markdown" && ctx.settings.previewMode === true;

  return (
    <div className="bnotch-widget-card" data-testid="notes-widget-card">
      <div className="bnotch-widget-header">
        <span className="bnotch-widget-label">{t("widgets.notes.title")}</span>
        <div className="bnotch-timer-actions">
          {notesMode === "markdown" ? (
            <button
              type="button"
              className="bnotch-chip-btn"
              onClick={() => ctx.onUpdateSetting("previewMode", !showPreview)}
            >
              {showPreview ? t("widgets.notes.edit") : t("widgets.notes.preview")}
            </button>
          ) : null}
          <button
            type="button"
            className="bnotch-chip-btn"
            onClick={() => setNotesMode(notesMode === "markdown" ? "plain" : "markdown")}
          >
            {notesMode === "markdown" ? t("widgets.notes.markdown") : t("widgets.notes.plain")}
          </button>
        </div>
      </div>

      {showPreview ? (
        <SafeMarkdownPreview source={notesText} />
      ) : (
        <textarea
          className="bnotch-notes-textarea"
          aria-label={t("widgets.notes.title")}
          placeholder={t("widgets.notes.placeholder")}
          value={notesText}
          rows={3}
          onFocus={() => ctx.setTypingLock(true)}
          onBlur={() => ctx.setTypingLock(false)}
          onChange={(e) => setNotesText(e.target.value)}
        />
      )}

      <div className="bnotch-peek-subtitle" data-testid="notes-save-status">
        {dirty ? "Saving..." : lastSavedAtMs ? t("widgets.notes.saved") : "Autosave ready"}
      </div>
    </div>
  );
}

export default NotesWidget;
