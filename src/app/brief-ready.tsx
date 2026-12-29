"use client";

import {
  useEffect,
  useReducer,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import { analyzeRequest, type BatchStatus } from "@/lib/analysis/client";
import type { Item } from "@/lib/analysis/schemas";
import { SLOT_LABELS } from "@/lib/analysis/slots";
import { REQUEST_EXAMPLES } from "@/lib/review/example";
import { PROVIDER_NOTICE } from "@/lib/llm-notice";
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
  selectQuestionDiff,
  selectReviewDiff,
} from "@/lib/review/store";
import { OriginalRequest } from "./original-request";
import {
  BatchProgress,
  FieldsPanel,
  QuestionsPanel,
  ReviewPanel,
  type ReviewFilter,
} from "./review-panels";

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
  const [reviewFilter, setReviewFilter] = useState<ReviewFilter>("all");
  const [editingRequest, setEditingRequest] = useState(true);
  const [exampleChoice, setExampleChoice] = useState<string>(
    REQUEST_EXAMPLES[0].id,
  );
  const [activeIds, setActiveIds] = useState<string[]>([]);
  const [format, setFormat] = useState<CopyFormat>("text");
  const [theme, setTheme] = useState<"light" | "dark">();
  const [error, setError] = useState("");
  const [copyNotice, setCopyNotice] = useState("");
  const [progress, setProgress] = useState<readonly BatchStatus[] | null>(null);
  const requestRef = useRef<AbortController | null>(null);

  useEffect(() => () => requestRef.current?.abort(), []);
  useEffect(() => {
    if (state.pendingReview) document.getElementById("diff-heading")?.focus();
  }, [state.pendingReview]);

  const { review } = state;
  const reviewDiff = selectReviewDiff(state);
  const questionDiff = selectQuestionDiff(state);
  const showingOriginal = review && !editingRequest;
  const batches = review?.details?.batches ?? [];
  const failed = batches.some(({ status }) => status === "not analysed");
  const limited =
    failed && batches.every(({ failedStage }) => failedStage === "extractor");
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

  async function analyze() {
    if (requestRef.current || !state.draft.trim()) return;
    const controller = new AbortController();
    requestRef.current = controller;
    setProgress([]);
    setError("");

    try {
      const next = await analyzeRequest(state.draft, {
        signal: controller.signal,
        onProgress: setProgress,
      });
      if (requestRef.current !== controller) return;
      dispatch({ type: "receive-review", review: next });
      chooseTab("review");
      if (!review) focus("tab-review");
      setActiveIds([]);
      setEditingRequest(false);
    } catch {
      if (requestRef.current === controller)
        setError("The request could not be analyzed. Please try again.");
    } finally {
      if (requestRef.current === controller) {
        requestRef.current = null;
        setProgress(null);
      }
    }
  }

  function tryExample() {
    const example = REQUEST_EXAMPLES.find(({ id }) => id === exampleChoice);
    if (!example) return;
    dispatch({
      type: "set-draft",
      text: example.text,
    });
    setEditingRequest(true);
    setError("");
    focus("request");
  }

  function reset() {
    requestRef.current?.abort();
    requestRef.current = null;
    setProgress(null);
    dispatch({ type: "reset" });
    setReviewFilter("all");
    chooseTab("review");
    setExampleChoice(REQUEST_EXAMPLES[0].id);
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

  function showSource(ids: string[], jump = false) {
    setActiveIds(ids);
    setEditingRequest(false);
    if (jump) {
      requestAnimationFrame(() => {
        const source = document.getElementById(`source-${ids[0]}`);
        source?.focus({ preventScroll: true });
        source?.scrollIntoView?.({ block: "nearest" });
      });
    }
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
        <p className="sr-only" role="status">
          {review
            ? `Analysis ready. ${review.items.filter(({ label }) => label === "confirmed").length} confirmed items.`
            : ""}
        </p>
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
              <div className="example-controls">
                <label className="sr-only" htmlFor="request-example">
                  Example request
                </label>
                <select
                  id="request-example"
                  value={exampleChoice}
                  onChange={(event) =>
                    setExampleChoice(event.currentTarget.value)
                  }
                  disabled={progress !== null}
                >
                  {REQUEST_EXAMPLES.map(({ id, label }) => (
                    <option key={id} value={id}>
                      {label}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="text-button"
                  onClick={tryExample}
                  disabled={progress !== null}
                >
                  Try example
                </button>
              </div>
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
                    readOnly={progress !== null}
                    onChange={(event) => {
                      dispatch({ type: "set-draft", text: event.target.value });
                      setError("");
                    }}
                  />
                </>
              )}
              {showingOriginal &&
                review.details &&
                (review.details.redactions.length ? (
                  <details className="redactions">
                    <summary>
                      Redacted contact details (
                      {review.details.redactions.length})
                    </summary>
                    <ul>
                      {review.details.redactions.map(
                        ({ kind, start, text }) => (
                          <li key={start}>
                            <strong>
                              {kind === "email" ? "Email" : "Phone"}
                            </strong>
                            <span>{text}</span>
                          </li>
                        ),
                      )}
                    </ul>
                  </details>
                ) : (
                  <p className="analysis-note">
                    No email addresses or phone numbers were redacted.
                  </p>
                ))}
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
                    onClick={() => void analyze()}
                    disabled={!state.draft.trim() || progress !== null}
                  >
                    {progress === null ? "Analyze request" : "Analyzing…"}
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
              {!showingOriginal && (
                <p className="analysis-note">
                  Email addresses and phone numbers are redacted before sending
                  text to {PROVIDER_NOTICE}.
                </p>
              )}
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

            {progress !== null && (
              <div className="analysis-notice" role="status">
                <p>Analyzing request…</p>
                <BatchProgress batches={progress} />
              </div>
            )}

            {state.pendingReview && (
              <div className="diff-panel" aria-labelledby="diff-heading">
                <h2 id="diff-heading" tabIndex={-1}>
                  Review re-analysis
                </h2>
                <p>Your edits will stay with either choice.</p>
                {state.pendingReview.details?.batches.some(
                  ({ status }) => status === "not analysed",
                ) && (
                  <BatchProgress
                    batches={state.pendingReview.details.batches}
                  />
                )}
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
                {questionDiff.length > 0 && (
                  <>
                    <h3>Question changes</h3>
                    <ul>
                      {questionDiff.map(({ id, before, after, retained }) => (
                        <li key={id}>
                          {before && <span>Previous: {before}</span>}
                          {after && <span>New: {after}</span>}
                          {retained && (
                            <span>
                              Your edited question will appear in Saved question
                              edits.
                            </span>
                          )}
                        </li>
                      ))}
                    </ul>
                  </>
                )}
                <div className="input-actions">
                  <button
                    type="button"
                    className="button primary"
                    onClick={() => {
                      dispatch({ type: "accept-review" });
                      setReviewFilter("all");
                      focus(`tab-${tab}`);
                    }}
                  >
                    Accept review
                  </button>
                  <button
                    type="button"
                    className="button secondary"
                    onClick={() => {
                      dispatch({ type: "reject-review" });
                      focus(`tab-${tab}`);
                    }}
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
                tabIndex={tab === view && !review ? 0 : undefined}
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
                    <>
                      {review.details?.shortRequest && (
                        <p className="analysis-notice">
                          Request names almost nothing concrete
                        </p>
                      )}
                      {failed ? (
                        <div className="analysis-notice">
                          <p>
                            {review.details?.limitReached
                              ? review.details.limitMessage
                              : limited
                                ? "Limited mode: pattern rules only"
                                : "Some batches could not be analysed"}
                          </p>
                          <BatchProgress batches={batches} />
                        </div>
                      ) : null}
                      {review.details?.incompleteExtraction && (
                        <p className="analysis-notice">
                          Incomplete AI analysis. Review the original request
                          for details the AI missed.
                        </p>
                      )}
                      {review.details?.checkerMode === "off" && (
                        <p className="analysis-note review-note">
                          Checker is off. Confirmation uses the extractor and
                          local rules.
                        </p>
                      )}
                      <ReviewPanel
                        items={review.items}
                        onQuote={goToBrief}
                        missingFirst={review.details?.shortRequest}
                        filter={reviewFilter}
                        onFilter={setReviewFilter}
                      />
                    </>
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
                {copyNotice ||
                  (review
                    ? "Copy your draft before refreshing or closing this page."
                    : "")}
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
            The original request stays in this browser session. BriefReady sends
            text to {PROVIDER_NOTICE} for extraction and, when enabled,
            checking, after redacting email addresses and phone numbers.
          </p>
        </footer>
      </main>
    </div>
  );
}
