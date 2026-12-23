// @vitest-environment node
import { expect, it } from "vitest";
import { POST } from "../../src/app/api/analyze/route";
import { analyzeRequest } from "../../src/lib/analysis/client";
import {
  batchResponseSchema,
  type BatchResponse,
} from "../../src/lib/analysis/protocol";
import { itemSchema } from "../../src/lib/analysis/schemas";
import { EXAMPLE_REQUEST } from "../../src/lib/review/example";

const live = it.skipIf(process.env.LIVE_LLM !== "1");

async function analyzeLive(raw: string) {
  const signal = AbortSignal.timeout(25_000);
  const started = performance.now();
  let calls = 0;
  const batches: BatchResponse[] = [];
  const statuses: number[] = [];
  const review = await analyzeRequest(raw, {
    signal,
    onProgress: () => {},
    sendBatch: async (spans, batchSignal) => {
      const base = process.env.LIVE_BASE_URL;
      const request = new Request(
        new URL("/api/analyze", base ?? "http://localhost"),
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ spans }),
          signal: batchSignal,
        },
      );
      const response = await (base ? fetch(request) : POST(request));
      statuses.push(response.status);
      expect(response.status, "live analysis HTTP status").toBe(200);
      calls += Number(response.headers.get("X-Analysis-Calls") ?? 0);
      const result = batchResponseSchema.parse(await response.json());
      expect(result.checkerMode).toBe("required");
      batches.push(result);
      return result;
    },
  });
  expect(review.details.batches).toHaveLength(1);
  expect(statuses).toEqual([200]);
  expect(
    review.details.batches.every(({ status }) => status === "analysed"),
  ).toBe(true);
  for (const item of review.items) {
    itemSchema.parse(item);
    if (item.start !== null && item.end !== null)
      expect(item.quote).toBe(raw.slice(item.start, item.end));
  }
  console.info(
    JSON.stringify({
      event: "live_verification",
      calls,
      elapsedMs: Math.round(performance.now() - started),
    }),
  );
  return { review, batch: batches[0], calls };
}

live(
  "verifies the vague example through the real analysis route",
  async () => {
    const { review, calls } = await analyzeLive(EXAMPLE_REQUEST);
    expect(calls).toBeGreaterThanOrEqual(1);
    for (const quote of ["modern", "quickly"])
      expect(review.items).toContainEqual(
        expect.objectContaining({ quote, label: "unclear" }),
      );
    for (const slot of [
      "pages_screens",
      "features",
      "content_owner",
      "deadline",
      "definition_of_done",
    ])
      expect(review.items).toContainEqual(
        expect.objectContaining({ slot, label: "missing" }),
      );
    expect(review.items.some(({ label }) => label === "confirmed")).toBe(false);
  },
  30_000,
);

live(
  "exercises the extractor and the live batched checker on explicit fake requirements",
  async () => {
    const { review, batch, calls } = await analyzeLive(
      "Build 15 pages. Use WordPress.",
    );
    expect(calls).toBe(2);
    expect(batch?.items.some(({ supported }) => supported === "yes")).toBe(
      true,
    );
    expect(review.items.some(({ label }) => label === "confirmed")).toBe(true);
  },
  30_000,
);
