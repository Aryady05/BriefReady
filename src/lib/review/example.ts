import {
  assembleReview,
  groundExtractions,
  inspectRequest,
} from "../analysis/consensus";
import type { Review } from "./store";

export const EXAMPLE_REQUEST = "Build a modern website quickly";

const inspection = inspectRequest(EXAMPLE_REQUEST);
const span = inspection.spans[0];
const websiteStart = span.text.indexOf("website");
const candidates = groundExtractions(inspection, [
  {
    spanId: span.id,
    slot: "deliverables",
    label: "confirmed",
    valueStart: websiteStart,
    valueEnd: websiteStart + "website".length,
  },
]);

// Simulated model verdicts drive the preview until the API is connected.
export const EXAMPLE_REVIEW: Review = assembleReview(
  inspection,
  candidates,
  new Map([[candidates[0].id, "yes"]]),
);
