import type { BatchStatus } from "@/lib/analysis/client";
import type { Item } from "@/lib/analysis/schemas";
import { SLOT_LABELS, type Slot } from "@/lib/analysis/slots";
import { CHECKLIST_PROVENANCE, EDITED_PROVENANCE } from "@/lib/review/export";
import {
  selectBrief,
  selectChecklist,
  selectQuestions,
  TO_BE_CONFIRMED,
} from "@/lib/review/store";

const labels = {
  confirmed: { text: "Confirmed", icon: "✓" },
  unclear: { text: "Unclear", icon: "?" },
  missing: { text: "Missing", icon: "−" },
} satisfies Record<Item["label"], { text: string; icon: string }>;

export type ReviewFilter = "all" | Item["label"];

const verdictLabels = {
  confirmed: "Confirmed",
  unclear: "Unclear",
  yes: "Yes",
  no: "No",
  partial: "Partial support",
  concrete: "Concrete pattern",
  vague: "Vague wording",
  "no-pattern": "No concrete pattern",
  "not-run": "Not run",
  unavailable: "Unavailable",
} satisfies Record<Item["verdicts"][keyof Item["verdicts"]], string>;

function WhyLabel({ item }: { item: Item }) {
  return (
    <details className="why-label">
      <summary>
        Why this label
        {item.label === "unclear" && (
          <span className="why-inline-reason">{item.reason}</span>
        )}
      </summary>
      <dl>
        <div>
          <dt>Item</dt>
          <dd>{item.id}</dd>
        </div>
        <div>
          <dt>Extractor</dt>
          <dd>{verdictLabels[item.verdicts.extractor]}</dd>
        </div>
        <div>
          <dt>Checker</dt>
          <dd>{verdictLabels[item.verdicts.checker]}</dd>
        </div>
        <div>
          <dt>Rules</dt>
          <dd>{verdictLabels[item.verdicts.rules]}</dd>
        </div>
        {item.label !== "unclear" && (
          <div className="why-reason">
            <dt>Reason</dt>
            <dd>{item.reason}</dd>
          </div>
        )}
      </dl>
    </details>
  );
}

export function ReviewPanel({
  items,
  onQuote,
  missingFirst,
  filter,
  onFilter,
}: {
  items: readonly Item[];
  onQuote: (item: Item) => void;
  missingFirst?: boolean;
  filter: ReviewFilter;
  onFilter: (filter: ReviewFilter) => void;
}) {
  const ordered: Item["label"][] = missingFirst
    ? ["missing", "unclear", "confirmed"]
    : ["confirmed", "unclear", "missing"];
  const groups = ordered.map((status) => ({
    status,
    entries: items.filter(({ label }) => label === status),
  }));
  const visibleItems = groups
    .filter(({ status }) => filter === "all" || filter === status)
    .flatMap(({ entries }) => entries);
  return (
    <>
      <div className="review-summary" role="group" aria-label="Review status">
        <button
          type="button"
          className="status status-filter status-all"
          aria-pressed={filter === "all"}
          onClick={() => onFilter("all")}
        >
          All {items.length}
        </button>
        {groups.map(({ status, entries }) => (
          <button
            key={status}
            type="button"
            className={`status status-filter status-${status}`}
            aria-pressed={filter === status}
            onClick={() => onFilter(status)}
          >
            <span aria-hidden="true">{labels[status].icon}</span>
            {entries.length} {labels[status].text}
          </button>
        ))}
      </div>
      <p
        className={
          visibleItems.length ? "sr-only" : "analysis-note review-note"
        }
        role="status"
      >
        {visibleItems.length
          ? `Showing ${visibleItems.length} of ${items.length} review items.`
          : filter === "all"
            ? "No review items."
            : `No ${labels[filter].text} items.`}
      </p>
      {visibleItems.length > 0 && (
        <ul className="review-list">
          {visibleItems.map((item) => (
            <li className="review-item" key={item.id}>
              <h3>{SLOT_LABELS[item.slot]}</h3>
              <span className={`status status-${item.label}`}>
                <span aria-hidden="true">{labels[item.label].icon}</span>
                {labels[item.label].text}
              </span>
              {item.quote !== null && (
                <div className="review-evidence">
                  <button
                    type="button"
                    className="quote-button"
                    onClick={() => onQuote(item)}
                  >
                    {item.quote}
                  </button>
                </div>
              )}
              <WhyLabel item={item} />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

export function BatchProgress({
  batches,
}: {
  batches: readonly BatchStatus[];
}) {
  if (!batches.length) return null;
  return (
    <ul className="batch-progress" aria-label="Analysis batches">
      {batches.map(({ firstSpan, lastSpan, status, failedStage }, index) => (
        <li key={firstSpan}>
          Batch {index + 1} (
          {firstSpan === lastSpan ? firstSpan : `${firstSpan}–${lastSpan}`}) ·{" "}
          {status}
          {failedStage === "checker" && " (checker unavailable)"}
        </li>
      ))}
    </ul>
  );
}

type FieldRows =
  ReturnType<typeof selectBrief> | ReturnType<typeof selectChecklist>;

interface FieldsPanelProps {
  rows: FieldRows;
  checklist: boolean;
  onEdit: (slot: Slot, text: string) => void;
  onUndo: (slot: Slot) => void;
  onSource: (ids: string[], jump?: boolean) => void;
}

export function FieldsPanel({
  rows,
  checklist,
  onEdit,
  onUndo,
  onSource,
}: FieldsPanelProps) {
  if (!rows.length) return <p className="empty-list">{TO_BE_CONFIRMED}</p>;

  return (
    <ul className="field-list">
      {rows.map(({ slot, field, differsFromClient }) => {
        const id = `${checklist ? "checklist" : "brief"}-${slot}`;
        const hasSource = field.itemIds.length > 0;
        return (
          <li className="field-row" key={slot}>
            {checklist && <span className="check-square" aria-hidden="true" />}
            <div className="field-content">
              <div className="field-top">
                <label htmlFor={id}>{SLOT_LABELS[slot]}</label>
                {hasSource && (
                  <button
                    type="button"
                    className="text-button"
                    onClick={() => onSource(field.itemIds, true)}
                  >
                    {field.itemIds.length > 1 ? "Show quotes" : "Show quote"}
                  </button>
                )}
              </div>
              <textarea
                id={id}
                className={field.origin === "tbc" ? "unresolved" : undefined}
                rows={Math.min(4, field.text.split("\n").length)}
                value={field.text}
                onFocus={() => {
                  if (hasSource) onSource(field.itemIds);
                }}
                onClick={() => {
                  if (hasSource) onSource(field.itemIds);
                }}
                onChange={(event) => onEdit(slot, event.target.value)}
              />
              {field.origin === "user-edited" && (
                <div className="field-notes">
                  <span>
                    {checklist ? CHECKLIST_PROVENANCE : EDITED_PROVENANCE}
                  </span>
                  {differsFromClient && (
                    <span className="difference">
                      Differs from client wording
                    </span>
                  )}
                  <button
                    type="button"
                    className="text-button"
                    onClick={() => onUndo(slot)}
                    aria-label={`Undo ${SLOT_LABELS[slot].toLowerCase()} edit`}
                  >
                    Undo
                  </button>
                </div>
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

type Questions = ReturnType<typeof selectQuestions>;

interface QuestionsPanelProps {
  questions: Questions;
  onEdit: (id: string, text: string) => void;
  onUndo: (id: string) => void;
  onUndoAnswer: (slot: Slot) => void;
}

export function QuestionsPanel({
  questions,
  onEdit,
  onUndo,
  onUndoAnswer,
}: QuestionsPanelProps) {
  function questionList(
    rows: Questions["open"],
    answered: boolean,
    retained = false,
  ) {
    return (
      <ol className="question-list">
        {rows.map((question, index) => (
          <li key={question.id} className="question-row">
            <span className="question-number" aria-hidden="true">
              {index + 1}.
            </span>
            <div className="field-content">
              <label className="sr-only" htmlFor={`question-${question.id}`}>
                {SLOT_LABELS[question.slot]} question
                {question.qualifier ? ` about ${question.qualifier}` : ""}
              </label>
              <textarea
                id={`question-${question.id}`}
                rows={2}
                value={question.text}
                onChange={(event) => onEdit(question.id, event.target.value)}
              />
              <div className="question-actions">
                {question.edited && (
                  <button
                    type="button"
                    className="text-button"
                    onClick={() => onUndo(question.id)}
                  >
                    {retained ? "Discard saved edit" : "Undo question edit"}
                  </button>
                )}
                {answered && (
                  <button
                    type="button"
                    className="text-button"
                    onClick={() => onUndoAnswer(question.slot)}
                  >
                    Undo answer
                  </button>
                )}
              </div>
            </div>
          </li>
        ))}
      </ol>
    );
  }

  return (
    <>
      {questions.open.length ? (
        questionList(questions.open, false)
      ) : (
        <p className="empty-list">No open questions.</p>
      )}
      {questions.answered.length > 0 && (
        <details className="answered-questions">
          <summary>Answered by you ({questions.answered.length})</summary>
          {questionList(questions.answered, true)}
        </details>
      )}
      {questions.retained.length > 0 && (
        <section aria-labelledby="retained-questions">
          <h3 id="retained-questions">Saved question edits</h3>
          <p className="analysis-note">
            Saved edits from the previous review are kept here separately from
            the client questions.
          </p>
          {questionList(questions.retained, false, true)}
        </section>
      )}
    </>
  );
}
