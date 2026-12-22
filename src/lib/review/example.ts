import type { Item } from "../analysis/schemas";
import { SLOTS } from "../analysis/slots";
import type { Review } from "./store";

export const EXAMPLE_REQUEST = "Build a modern website quickly";

function citedItem(
  id: string,
  slot: Item["slot"],
  label: "confirmed" | "unclear",
  wording: string,
  reason: string,
): Item {
  const start = EXAMPLE_REQUEST.indexOf(wording);
  const end = start + wording.length;
  const quote = EXAMPLE_REQUEST.slice(start, end);
  return {
    id,
    slot,
    label,
    spanId: "S1",
    start,
    end,
    quote,
    value: quote,
    reason,
    verdicts: {
      extractor: label,
      checker: "not-run",
      rules: label === "unclear" ? "vague" : "not-run",
    },
  };
}

const cited = [
  citedItem(
    "I1",
    "deliverables",
    "confirmed",
    "website",
    "The client explicitly requested a website.",
  ),
  citedItem(
    "I2",
    "design_direction",
    "unclear",
    "modern",
    "Modern leaves the visual direction open.",
  ),
  citedItem(
    "I3",
    "deadline",
    "unclear",
    "quickly",
    "Quickly gives no delivery date.",
  ),
];

const missing: Item[] = SLOTS.filter(
  (slot) => !cited.some((item) => item.slot === slot),
).map((slot) => ({
  id: `missing-${slot}`,
  slot,
  label: "missing",
  spanId: null,
  start: null,
  end: null,
  quote: null,
  value: null,
  reason: "The request provides no detail for this field.",
  verdicts: { extractor: "not-run", checker: "not-run", rules: "not-run" },
}));

export const EXAMPLE_REVIEW: Review = {
  raw: EXAMPLE_REQUEST,
  items: [...cited, ...missing],
  questions: [
    {
      id: "pages_screens",
      slot: "pages_screens",
      text: "Which pages should the website include?",
    },
    {
      id: "features",
      slot: "features",
      text: "Which features do you need at launch?",
    },
    {
      id: "deadline",
      slot: "deadline",
      text: "When you say ‘quickly’, what delivery date are you aiming for?",
    },
    {
      id: "content_owner",
      slot: "content_owner",
      text: "Who will provide the copy, images, and other content?",
    },
    {
      id: "modern",
      slot: "design_direction",
      text: "What does ‘modern’ mean to you? Could you share examples you like?",
    },
    {
      id: "definition_of_done",
      slot: "definition_of_done",
      text: "What should be in place for you to sign off on the website?",
    },
    {
      id: "constraints_tech",
      slot: "constraints_tech",
      text: "Are there any platforms or technical constraints we should plan for?",
    },
    {
      id: "responsibilities",
      slot: "responsibilities",
      text: "Who should handle feedback, approvals, and launch?",
    },
  ],
};
