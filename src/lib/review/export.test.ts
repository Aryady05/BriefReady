import { describe, expect, it } from "vitest";
import {
  assembleReview,
  groundExtractions,
  inspectRequest,
} from "../analysis/consensus";
import { EXAMPLE_REQUEST } from "./example";
import { formatCopy } from "./export";
import { initialReviewState, reviewReducer } from "./store";

const inspection = inspectRequest(EXAMPLE_REQUEST);
const start = EXAMPLE_REQUEST.indexOf("website");
const candidates = groundExtractions(inspection, [
  {
    spanId: "S1",
    slot: "deliverables",
    label: "confirmed",
    valueStart: start,
    valueEnd: start + "website".length,
  },
]);
const example = assembleReview(
  inspection,
  candidates,
  new Map([[candidates[0].id, "yes"]]),
);

const exampleState = reviewReducer(
  reviewReducer(initialReviewState, {
    type: "set-draft",
    text: EXAMPLE_REQUEST,
  }),
  { type: "receive-review", review: example },
);

describe("copy draft", () => {
  it("copies confirmed facts and unresolved placeholders in plain text", () => {
    const brief = formatCopy(exampleState, "brief", "text");
    expect(brief).toContain("Deliverables: website");
    expect(brief).toContain("Design direction: To be confirmed");
    expect(brief).toContain("Deadline: To be confirmed");
    expect(brief).not.toMatch(/modern|quickly/u);
    expect(formatCopy(exampleState, "checklist", "text")).not.toMatch(
      /modern|quickly/u,
    );
  });

  it("marks answers as user edits and leaves their answered questions out of the client copy", () => {
    const state = reviewReducer(exampleState, {
      type: "edit-field",
      slot: "pages_screens",
      text: "A <draft> page",
    });
    const markdown = formatCopy(state, "all", "markdown");
    expect(markdown).toContain("## Draft brief");
    expect(markdown).toContain(
      "A \\<draft\\> page (Added by you, not from the client request)",
    );
    expect(markdown).toContain(
      "- [ ] Pages and screens: A \\<draft\\> page — Entered by you \\(not from client\\)",
    );
    expect(markdown).toContain("## Questions for the client");
    expect(markdown).not.toContain("Which pages or screens should we include?");
  });
});
