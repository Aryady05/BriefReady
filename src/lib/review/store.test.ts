import { describe, expect, it } from "vitest";
import {
  initialReviewState,
  reviewReducer,
  selectBrief,
  selectChecklist,
  selectQuestions,
  selectQuestionDiff,
  selectReviewDiff,
  type Review,
  type ReviewState,
} from "./store";

function exampleReview(raw = "Build 15 pages"): Review {
  return {
    raw,
    items: [
      {
        id: "I1",
        slot: "pages_screens",
        label: "confirmed",
        spanId: "S1",
        start: 6,
        end: raw.length,
        quote: raw.slice(6),
        value: raw.slice(6),
        reason: "Explicit page count",
        verdicts: { extractor: "confirmed", checker: "yes", rules: "concrete" },
      },
    ],
    questions: [
      {
        id: "deadline",
        slot: "deadline",
        text: "When does this need to be ready?",
      },
      {
        id: "features",
        slot: "features",
        text: "Which features should be included?",
      },
    ],
  };
}

function analysedState(): ReviewState {
  const review = exampleReview();
  const state = reviewReducer(initialReviewState, {
    type: "set-draft",
    text: review.raw,
  });
  return reviewReducer(state, { type: "receive-review", review });
}

describe("review reducer and selectors", () => {
  it("snapshots agreement across fresh, edited, undone, reset, and re-analyzed states", () => {
    const fresh = analysedState();
    const edited = reviewReducer(fresh, {
      type: "edit-field",
      slot: "deadline",
      text: "21 July",
    });
    const undone = reviewReducer(edited, {
      type: "undo-field",
      slot: "deadline",
    });
    const reset = reviewReducer(edited, { type: "reset" });
    const replacement = exampleReview("Build 5 pages");
    const pending = reviewReducer(
      reviewReducer(edited, { type: "set-draft", text: replacement.raw }),
      { type: "receive-review", review: replacement },
    );
    const reanalyzed = reviewReducer(pending, { type: "accept-review" });
    const views = Object.fromEntries(
      Object.entries({ fresh, edited, undone, reset, reanalyzed }).map(
        ([name, state]) => {
          const brief = selectBrief(state);
          const checklist = selectChecklist(state);
          expect(checklist).toEqual(
            brief.filter(({ field }) => field.origin !== "tbc"),
          );
          const questions = selectQuestions(state);
          for (const question of questions.answered) {
            expect(
              brief.find(({ slot }) => slot === question.slot)?.field.origin,
            ).toBe("user-edited");
          }
          return [
            name,
            {
              brief: brief.filter(
                ({ slot }) => slot === "pages_screens" || slot === "deadline",
              ),
              checklist,
              openQuestions: questions.open.map(({ id }) => id),
              answeredQuestions: questions.answered.map(({ id }) => id),
            },
          ];
        },
      ),
    );
    expect(views).toMatchSnapshot();
  });

  it("keeps source IDs on an edited confirmed field", () => {
    const state = reviewReducer(analysedState(), {
      type: "edit-field",
      slot: "pages_screens",
      text: "12 pages",
    });
    expect(
      selectBrief(state).find(({ slot }) => slot === "pages_screens"),
    ).toEqual({
      slot: "pages_screens",
      field: { text: "12 pages", origin: "user-edited", itemIds: ["I1"] },
      differsFromClient: true,
    });
  });

  it("undoes a field edit and restores the related question", () => {
    const original = analysedState();
    const edited = reviewReducer(original, {
      type: "edit-field",
      slot: "deadline",
      text: "21 July",
    });
    expect(selectQuestions(edited).answered.map(({ id }) => id)).toEqual([
      "deadline",
    ]);
    expect(
      reviewReducer(edited, { type: "undo-field", slot: "deadline" }),
    ).toEqual(original);
    expect(selectQuestions(original).open.map(({ id }) => id)).toEqual([
      "deadline",
      "features",
    ]);
  });

  it("edits and undoes a question without changing the review", () => {
    const original = analysedState();
    const edited = reviewReducer(original, {
      type: "edit-question",
      id: "deadline",
      text: "What is the launch date?",
    });
    expect(selectQuestions(edited).open[0]).toMatchObject({
      text: "What is the launch date?",
      edited: true,
    });
    expect(
      reviewReducer(edited, { type: "undo-question", id: "deadline" }),
    ).toEqual(original);
  });

  it("resets the pasted request, review, pending review, and edits", () => {
    const edited = reviewReducer(analysedState(), {
      type: "edit-field",
      slot: "deadline",
      text: "21 July",
    });
    const next = reviewReducer(edited, {
      type: "receive-review",
      review: exampleReview(),
    });
    expect(reviewReducer(next, { type: "reset" })).toEqual(initialReviewState);
  });

  it("holds a rerun for review and preserves edits after either decision", () => {
    const original = analysedState();
    const edited = reviewReducer(original, {
      type: "edit-field",
      slot: "pages_screens",
      text: "12 pages",
    });
    const replacement = exampleReview("Build 5 pages");
    const newDraft = reviewReducer(edited, {
      type: "set-draft",
      text: replacement.raw,
    });
    const pending = reviewReducer(newDraft, {
      type: "receive-review",
      review: replacement,
    });
    expect(pending.review).toBe(original.review);
    expect(selectReviewDiff(pending)).toEqual([
      { slot: "pages_screens", before: "15 pages", after: "5 pages" },
    ]);
    expect(reviewReducer(pending, { type: "reject-review" })).toEqual(newDraft);

    const accepted = reviewReducer(pending, { type: "accept-review" });
    expect(accepted.review).toBe(replacement);
    expect(accepted.pendingReview).toBeNull();
    expect(selectChecklist(accepted)[0].field.text).toBe("12 pages");
    const undone = reviewReducer(accepted, {
      type: "undo-field",
      slot: "pages_screens",
    });
    expect(selectChecklist(undone)[0].field.text).toBe("5 pages");
  });

  it("ignores a result for a replaced draft", () => {
    const state = reviewReducer(analysedState(), {
      type: "set-draft",
      text: "New request",
    });
    expect(
      reviewReducer(state, { type: "receive-review", review: exampleReview() }),
    ).toBe(state);
  });

  it("requires a decision on a rerun even when the user made no edits", () => {
    const original = analysedState();
    const next = exampleReview("Build 5 pages");
    const changed = reviewReducer(original, {
      type: "set-draft",
      text: next.raw,
    });
    const pending = reviewReducer(changed, {
      type: "receive-review",
      review: next,
    });
    expect(pending.review).toBe(original.review);
    expect(pending.pendingReview).toBe(next);
    expect(reviewReducer(pending, { type: "reject-review" }).review).toBe(
      original.review,
    );
    expect(reviewReducer(pending, { type: "accept-review" }).review).toBe(next);
  });

  it("keeps a removed question edit separate, allows editing and restores it if the question returns", () => {
    const edited = reviewReducer(analysedState(), {
      type: "edit-question",
      id: "deadline",
      text: "What is the launch date?",
    });
    const replacement = { ...exampleReview(), questions: [] };
    const pending = reviewReducer(edited, {
      type: "receive-review",
      review: replacement,
    });
    expect(selectQuestionDiff(pending)).toContainEqual({
      id: "deadline",
      before: "When does this need to be ready?",
      after: undefined,
      retained: true,
    });
    const accepted = reviewReducer(pending, { type: "accept-review" });
    expect(selectQuestions(accepted).open).toEqual([]);
    expect(selectQuestions(accepted).retained).toEqual([
      {
        id: "deadline",
        slot: "deadline",
        text: "What is the launch date?",
        edited: true,
      },
    ]);
    const updated = reviewReducer(accepted, {
      type: "edit-question",
      id: "deadline",
      text: "What time is the launch?",
    });
    expect(selectQuestions(updated).retained[0].text).toBe(
      "What time is the launch?",
    );
    const returned = reviewReducer(
      reviewReducer(updated, {
        type: "receive-review",
        review: exampleReview(),
      }),
      { type: "accept-review" },
    );
    expect(selectQuestions(returned).retained).toEqual([]);
    expect(selectQuestions(returned).open[0].text).toBe(
      "What time is the launch?",
    );
    expect(
      selectQuestions(
        reviewReducer(updated, { type: "undo-question", id: "deadline" }),
      ).retained,
    ).toEqual([]);
  });

  it("keeps the brief, checklist, and questions in agreement after adding an answer", () => {
    const state = reviewReducer(analysedState(), {
      type: "edit-field",
      slot: "deadline",
      text: "21 July",
    });
    expect({
      brief: selectBrief(state).find(({ slot }) => slot === "deadline"),
      checklist: selectChecklist(state).find(({ slot }) => slot === "deadline"),
      questions: selectQuestions(state),
    }).toMatchInlineSnapshot(`
      {
        "brief": {
          "differsFromClient": false,
          "field": {
            "itemIds": [],
            "origin": "user-edited",
            "text": "21 July",
          },
          "slot": "deadline",
        },
        "checklist": {
          "differsFromClient": false,
          "field": {
            "itemIds": [],
            "origin": "user-edited",
            "text": "21 July",
          },
          "slot": "deadline",
        },
        "questions": {
          "answered": [
            {
              "edited": false,
              "id": "deadline",
              "slot": "deadline",
              "text": "When does this need to be ready?",
            },
          ],
          "open": [
            {
              "edited": false,
              "id": "features",
              "slot": "features",
              "text": "Which features should be included?",
            },
          ],
          "retained": [],
        },
      }
    `);
  });
});
