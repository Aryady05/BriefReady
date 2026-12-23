import type { BriefField, Item } from "../analysis/schemas";
import type { ClientQuestion } from "../analysis/questions";
import type { AnalysisDetails } from "../analysis/client";
import { SLOTS, type Slot } from "../analysis/slots";

export const TO_BE_CONFIRMED = "To be confirmed";

type QuestionRow = ClientQuestion & { edited: boolean };

export interface Review {
  raw: string;
  items: readonly Item[];
  questions: readonly ClientQuestion[];
  details?: AnalysisDetails;
}

export interface ReviewState {
  draft: string;
  review: Review | null;
  pendingReview: Review | null;
  fieldEdits: Partial<Record<Slot, string>>;
  questionEdits: Readonly<Record<string, string>>;
  retainedQuestions: readonly ClientQuestion[];
}

type ReviewAction =
  | { type: "set-draft"; text: string }
  | { type: "receive-review"; review: Review }
  | { type: "edit-field"; slot: Slot; text: string }
  | { type: "undo-field"; slot: Slot }
  | { type: "edit-question"; id: string; text: string }
  | { type: "undo-question"; id: string }
  | { type: "accept-review" }
  | { type: "reject-review" }
  | { type: "reset" };

export const initialReviewState: ReviewState = {
  draft: "",
  review: null,
  pendingReview: null,
  fieldEdits: {},
  questionEdits: {},
  retainedQuestions: [],
};

function baseField(review: Review | null, slot: Slot): BriefField {
  const evidence = review?.items.filter(
    (item) =>
      item.slot === slot && item.label === "confirmed" && item.quote !== null,
  );
  if (!evidence?.length)
    return { text: TO_BE_CONFIRMED, origin: "tbc", itemIds: [] };

  return {
    text: evidence.map((item) => item.quote).join("\n"),
    origin: "confirmed",
    itemIds: evidence.map((item) => item.id),
  };
}

export function reviewReducer(
  state: ReviewState,
  action: ReviewAction,
): ReviewState {
  switch (action.type) {
    case "set-draft":
      return { ...state, draft: action.text, pendingReview: null };
    case "receive-review":
      if (action.review.raw !== state.draft) return state;
      if (state.review) {
        return { ...state, pendingReview: action.review };
      }
      return { ...state, review: action.review, pendingReview: null };
    case "edit-field": {
      const fieldEdits = { ...state.fieldEdits, [action.slot]: action.text };
      if (action.text === baseField(state.review, action.slot).text)
        delete fieldEdits[action.slot];
      return { ...state, fieldEdits };
    }
    case "undo-field": {
      const fieldEdits = { ...state.fieldEdits };
      delete fieldEdits[action.slot];
      return { ...state, fieldEdits };
    }
    case "edit-question": {
      const active = state.review?.questions.find(({ id }) => id === action.id);
      const source =
        active ?? state.retainedQuestions.find(({ id }) => id === action.id);
      if (!source) return state;
      const questionEdits = {
        ...state.questionEdits,
        [action.id]: action.text,
      };
      if (active && action.text === active.text)
        delete questionEdits[action.id];
      return { ...state, questionEdits };
    }
    case "undo-question": {
      const questionEdits = { ...state.questionEdits };
      delete questionEdits[action.id];
      return {
        ...state,
        questionEdits,
        retainedQuestions: state.retainedQuestions.filter(
          ({ id }) => id !== action.id,
        ),
      };
    }
    case "accept-review": {
      if (!state.pendingReview) return state;
      const activeIds = new Set(
        state.pendingReview.questions.map(({ id }) => id),
      );
      const retainedQuestions = [
        ...state.retainedQuestions,
        ...(state.review?.questions ?? []),
      ].filter(
        ({ id }) => !activeIds.has(id) && state.questionEdits[id] !== undefined,
      );
      return {
        ...state,
        review: state.pendingReview,
        pendingReview: null,
        retainedQuestions,
      };
    }
    case "reject-review":
      return { ...state, pendingReview: null };
    case "reset":
      return initialReviewState;
  }
}

export function selectBrief(state: ReviewState) {
  return SLOTS.map((slot) => {
    const original = baseField(state.review, slot);
    const edit = state.fieldEdits[slot];
    const field: BriefField =
      edit === undefined
        ? original
        : { ...original, text: edit, origin: "user-edited" };
    return {
      slot,
      field,
      differsFromClient:
        original.origin === "confirmed" &&
        edit !== undefined &&
        edit !== original.text,
    };
  });
}

export function selectChecklist(state: ReviewState) {
  return selectBrief(state).filter(({ field }) => field.origin !== "tbc");
}

export function selectQuestions(state: ReviewState) {
  const open: QuestionRow[] = [];
  const answered: QuestionRow[] = [];
  for (const question of state.review?.questions ?? []) {
    const edit = state.questionEdits[question.id];
    const row = {
      ...question,
      text: edit ?? question.text,
      edited: edit !== undefined,
    };
    const hasAnswer =
      baseField(state.review, question.slot).origin === "tbc" &&
      Boolean(state.fieldEdits[question.slot]?.trim());
    (hasAnswer ? answered : open).push(row);
  }
  const retained = state.retainedQuestions.map((question) => ({
    ...question,
    text: state.questionEdits[question.id] ?? question.text,
    edited: true,
  }));
  return { open, answered, retained };
}

export function selectQuestionDiff(state: ReviewState) {
  const previous = state.review?.questions ?? [];
  const next = state.pendingReview?.questions ?? previous;
  const beforeById = new Map(
    previous.map((question) => [question.id, question]),
  );
  const afterById = new Map(next.map((question) => [question.id, question]));
  const ids = new Set([...beforeById.keys(), ...afterById.keys()]);
  return [...ids].flatMap((id) => {
    const before = beforeById.get(id)?.text;
    const after = afterById.get(id)?.text;
    if (before === after) return [];
    return [
      {
        id,
        before,
        after,
        retained: after === undefined && state.questionEdits[id] !== undefined,
      },
    ];
  });
}

export function selectReviewDiff(state: ReviewState) {
  const pending = state.pendingReview;
  if (!pending) return [];

  function describeSlot(review: Review | null, slot: Slot) {
    const brief = baseField(review, slot).text;
    const unclear = (review?.items ?? [])
      .filter((item) => item.slot === slot && item.label === "unclear")
      .map((item) => `Unclear — ${item.quote}`);
    return [brief, ...unclear].join("\n");
  }

  return SLOTS.flatMap((slot) => {
    const before = describeSlot(state.review, slot);
    const after = describeSlot(pending, slot);
    return before === after ? [] : [{ slot, before, after }];
  });
}
