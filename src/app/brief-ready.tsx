"use client";

import { useReducer, useState, type KeyboardEvent } from "react";
import type { Item } from "@/lib/analysis/schemas";
import { SLOT_LABELS } from "@/lib/analysis/slots";
import { EXAMPLE_REQUEST, EXAMPLE_REVIEW } from "@/lib/review/example";
import {
  formatCopy,
  type CopyFormat,
  type CopySection,
} from "@/lib/review/export";
import {
  initialReviewState,
  reviewReducer,
  selectBrief,
  selectChecklist,
  selectQuestions,
  selectReviewDiff,
} from "@/lib/review/store";
import { OriginalRequest } from "./original-request";
import { FieldsPanel, QuestionsPanel, ReviewPanel } from "./review-panels";

const tabs = ["review", "brief", "checklist", "questions"] as const;
type Tab = (typeof tabs)[number];
const tabLabels: Record<Tab, string> = {
  review: "Review",
  brief: "Brief",
  checklist: "Checklist",
  questions: "Questions",
};
const focus = (id: string) =>
  requestAnimationFrame(() => document.getElementById(id)?.focus());

export default function BriefReady() {
  const [state, dispatch] = useReducer(reviewReducer, initialReviewState);
  const [tab, setTab] = useState<Tab>("review");
  const [editingRequest, setEditingRequest] = useState(true);
  const [activeIds, setActiveIds] = useState<string[]>([]);
  const [format, setFormat] = useState<CopyFormat>("text");
  const [theme, setTheme] = useState<"light" | "dark">();
  const [error, setError] = useState("");
  const [copyNotice, setCopyNotice] = useState("");

  const { review } = state;
  const reviewDiff = selectReviewDiff(state);
  const showingOriginal = review && !editingRequest;
  const outputLabel =
    tab === "brief"
      ? "Draft brief"
      : tab === "checklist"
        ? "Deliverables checklist"
        : "Questions for the client";

  function chooseTab(next: Tab) {
    setTab(next);
    setCopyNotice("");
  }

  function navigateTabs(event: KeyboardEvent<HTMLButtonElement>, from: Tab) {
    const position = tabs.indexOf(from);
    let next: Tab;
    switch (event.key) {
      case "ArrowRight":
        next = tabs[(position + 1) % tabs.length];
        break;
      case "ArrowLeft":
        next = tabs[(position + tabs.length - 1) % tabs.length];
        break;
      case "Home":
        next = tabs[0];
        break;
      case "End":
        next = tabs[tabs.length - 1];
        break;
      default:
        return;
    }
    event.preventDefault();
    chooseTab(next);
    focus(`tab-${next}`);
  }

  function analyse() {
    if (state.draft !== EXAMPLE_REQUEST) {
      setError(
        "This preview can analyze the built-in example. Select Try example to load it.",
      );
      return;
    }
    dispatch({ type: "receive-review", review: EXAMPLE_REVIEW });
    chooseTab("review");
    setActiveIds([]);
    setEditingRequest(false);
    setError("");
  }

  function tryExample() {
    dispatch({ type: "set-draft", text: EXAMPLE_REQUEST });
    setEditingRequest(true);
    setError("");
    focus("request");
  }

  function reset() {
    dispatch({ type: "reset" });
    chooseTab("review");
    setEditingRequest(true);
    setActiveIds([]);
    setError("");
    focus("request");
  }

  function goToBrief(item: Item) {
    chooseTab("brief");
    setActiveIds([item.id]);
    focus(`brief-${item.slot}`);
  }

  function showSource(ids: string[]) {
    setActiveIds(ids);
    setEditingRequest(false);
  }

  async function copy(section: CopySection) {
    const text = formatCopy(state, section, format);
    try {
      if (!text) return;
      await navigator.clipboard.writeText(text);
      setCopyNotice(
        section === "all"
          ? "All outputs copied."
          : `${tabLabels[section]} copied.`,
      );
    } catch {
      setCopyNotice(
        "Clipboard unavailable. Select the text to copy it manually.",
      );
    }
  }

  function toggleTheme() {
    const current =
      theme ??
      (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
    setTheme(current === "light" ? "dark" : "light");
  }

  return (
    <div className="app" data-theme={theme}>
      <header className="site-header">
        <div className="frame header-inner">
          <p className="wordmark">
            BriefReady<span aria-hidden="true">.</span>
          </p>
          <button
            type="button"
            className="theme-button"
            onClick={toggleTheme}
            aria-label="Switch color theme"
            title="Switch color theme"
          >
            <span aria-hidden="true">◐</span>
          </button>
        </div>
      </header>

      <main className="frame main-content">
        <div className="intro">
          <h1>Turn a request into a brief</h1>
          <p>
            Paste one client message. See what’s confirmed and what to ask
            before you start.
          </p>
        </div>

        <div className="workspace">
          <section
            className="panel input-panel"
            aria-labelledby="input-heading"
          >
            <div className="panel-heading">
              <h2 id="input-heading">Original request</h2>
              <button
                type="button"
                className="text-button"
                onClick={tryExample}
              >
                Try example
              </button>
            </div>
            <div className="input-body">
              {showingOriginal ? (
                <OriginalRequest
                  raw={review.raw}
                  items={review.items}
                  activeIds={activeIds}
                  onQuote={goToBrief}
                />
              ) : (
                <>
                  <label className="sr-only" htmlFor="request">
                    Client request
                  </label>
                  <textarea
                    id="request"
                    className="request-input"
                    placeholder="Paste a single chat message or email…"
                    value={state.draft}
                    onChange={(event) => {
                      dispatch({ type: "set-draft", text: event.target.value });
                      setError("");
                    }}
                  />
                </>
              )}
              {error && (
                <p className="error" role="alert">
                  {error}
                </p>
              )}
              <div className="input-actions">
                {showingOriginal ? (
                  <button
                    type="button"
                    className="button primary"
                    onClick={() => {
                      setEditingRequest(true);
                      focus("request");
                    }}
                  >
                    Edit request
                  </button>
                ) : (
                  <button
                    type="button"
                    className="button primary"
                    onClick={analyse}
                    disabled={!state.draft.trim()}
                  >
                    Analyze request
                  </button>
                )}
                <button
                  type="button"
                  className="button secondary"
                  onClick={reset}
                  disabled={!state.draft && !review}
                >
                  Reset
                </button>
              </div>
            </div>
          </section>

          <section
            className="panel output-panel"
            aria-label="Request review and draft"
          >
            <div className="tab-bar" role="tablist" aria-label="Draft views">
              {tabs.map((view) => (
                <button
                  type="button"
                  role="tab"
                  id={`tab-${view}`}
                  key={view}
                  aria-selected={tab === view}
                  aria-controls={`panel-${view}`}
                  tabIndex={tab === view ? 0 : -1}
                  onClick={() => chooseTab(view)}
                  onKeyDown={(event) => navigateTabs(event, view)}
                >
                  {tabLabels[view]}
                </button>
              ))}
            </div>

            {state.pendingReview && (
              <div className="diff-panel" aria-labelledby="diff-heading">
                <h2 id="diff-heading">Review re-analysis</h2>
                <p>Your edits will stay with either choice.</p>
                {reviewDiff.length ? (
                  <ul>
                    {reviewDiff.map(({ slot, before, after }) => (
                      <li key={slot}>
                        <strong>{SLOT_LABELS[slot]}</strong>
                        <span>Previous: {before}</span>
                        <span>New: {after}</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p>The extracted brief and unclear quotes are the same.</p>
                )}
                <div className="input-actions">
                  <button
                    type="button"
                    className="button primary"
                    onClick={() => dispatch({ type: "accept-review" })}
                  >
                    Accept review
                  </button>
                  <button
                    type="button"
                    className="button secondary"
                    onClick={() => dispatch({ type: "reject-review" })}
                  >
                    Keep previous review
                  </button>
                </div>
              </div>
            )}

            {tabs.map((view) => (
              <div
                key={view}
                id={`panel-${view}`}
                role="tabpanel"
                aria-labelledby={`tab-${view}`}
                hidden={tab !== view}
              >
                {tab === view &&
                  (!review ? (
                    <div className="empty-state">
                      <div className="empty-icon" aria-hidden="true">
                        <span />
                        <span />
                        <span />
                      </div>
                      <h2>
                        {view === "review"
                          ? "Your review appears here"
                          : outputLabel}
                      </h2>
                      <p>
                        Analyze a request to see the review and editable draft.
                      </p>
                    </div>
                  ) : view === "review" ? (
                    <ReviewPanel items={review.items} onQuote={goToBrief} />
                  ) : (
                    <>
                      <div className="output-heading">
                        <h2>{outputLabel}</h2>
                        <button
                          type="button"
                          className="button secondary"
                          disabled={
                            view === "questions" &&
                            !formatCopy(state, "questions", format)
                          }
                          onClick={() => void copy(view)}
                        >
                          Copy {tabLabels[view].toLowerCase()}
                        </button>
                      </div>
                      {view === "questions" ? (
                        <QuestionsPanel
                          questions={selectQuestions(state)}
                          onEdit={(id, text) =>
                            dispatch({ type: "edit-question", id, text })
                          }
                          onUndo={(id) =>
                            dispatch({ type: "undo-question", id })
                          }
                          onUndoAnswer={(slot) =>
                            dispatch({ type: "undo-field", slot })
                          }
                        />
                      ) : (
                        <FieldsPanel
                          checklist={view === "checklist"}
                          rows={
                            view === "brief"
                              ? selectBrief(state)
                              : selectChecklist(state)
                          }
                          onEdit={(slot, text) =>
                            dispatch({ type: "edit-field", slot, text })
                          }
                          onUndo={(slot) =>
                            dispatch({ type: "undo-field", slot })
                          }
                          onSource={showSource}
                        />
                      )}
                    </>
                  ))}
              </div>
            ))}

            <div className="copy-toolbar">
              <p className="copy-notice" role="status">
                {copyNotice}
              </p>
              <label className="sr-only" htmlFor="copy-format">
                Copy format
              </label>
              <select
                id="copy-format"
                value={format}
                disabled={!review}
                onChange={(event) =>
                  setFormat(event.target.value as CopyFormat)
                }
              >
                <option value="text">Plain text</option>
                <option value="markdown">Markdown</option>
              </select>
              <button
                type="button"
                className="button secondary"
                onClick={() => void copy("all")}
                disabled={!review}
              >
                Copy all
              </button>
            </div>
          </section>
        </div>

        <footer className="about">
          <h2>About this analysis</h2>
          <p>
            The original request stays in this browser session. Live analysis
            will send text to Google Gemini after redacting email addresses and
            phone numbers. This preview uses a built-in example.
          </p>
        </footer>
      </main>
    </div>
  );
}
