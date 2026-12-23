// @vitest-environment node
import { performance } from "node:perf_hooks";
import { expect, it } from "vitest";
import { extractRequirements } from "../../src/lib/analysis/extractor";
import {
  assembleReview,
  groundExtractions,
  inspectRequest,
} from "../../src/lib/analysis/consensus";
import { itemSchema } from "../../src/lib/analysis/schemas";

it("verifies one live extraction using only the fake example", async () => {
  if (process.env.LIVE_LLM !== "1")
    throw new Error("Set LIVE_LLM=1 to authorize the live provider test.");
  const raw = "Build a modern website quickly";
  const inspection = inspectRequest(raw);
  const [first, ...rest] = inspection.spans.map(({ id, text }) => ({
    id,
    text,
  }));
  const started = performance.now();
  let extracted;
  try {
    extracted = await extractRequirements(
      [first, ...rest],
      AbortSignal.timeout(10_000),
    );
  } catch (error) {
    const category =
      error instanceof Error
        ? error.message.startsWith(
            "Missing required server environment variable",
          )
          ? "missing server configuration"
          : error.message.includes("AbortSignal")
            ? "abort signal configuration"
            : error.message.includes("constructor")
              ? "SDK initialization"
              : error.constructor.name
        : "unknown failure";
    const status =
      typeof error === "object" && error !== null && "status" in error
        ? Number(error.status)
        : undefined;
    throw new Error(
      `Live extraction failed after ${Math.round(performance.now() - started)} ms. HTTP status ${Number.isFinite(status) ? status : "unreported"}. Category ${category}.`,
    );
  }
  const elapsed = performance.now() - started;
  expect(elapsed).toBeLessThan(10_000);
  const review = assembleReview(
    inspection,
    groundExtractions(inspection, extracted),
    new Map(),
    "off",
  );
  for (const quote of ["modern", "quickly"]) {
    expect(review.items).toContainEqual(
      expect.objectContaining({ quote, label: "unclear" }),
    );
  }
  for (const slot of [
    "pages_screens",
    "features",
    "content_owner",
    "deadline",
    "definition_of_done",
  ]) {
    expect(review.items).toContainEqual(
      expect.objectContaining({ slot, label: "missing" }),
    );
  }
  expect(review.items.some(({ label }) => label === "confirmed")).toBe(false);
  for (const item of review.items) {
    itemSchema.parse(item);
    if (item.start !== null && item.end !== null)
      expect(item.quote).toBe(raw.slice(item.start, item.end));
  }
  console.log(
    `Live extraction accepted the configured model and returned ${extracted.length} valid items in ${Math.round(elapsed)} ms. Checker was not called.`,
  );
}, 15_000);
