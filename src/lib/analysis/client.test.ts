import { describe, expect, it, vi } from "vitest";
import { analyzeRequest, type BatchStatus } from "./client";
import { inspectRequest } from "./consensus";
import { validateExtractions, type ModelSpan } from "./protocol";
import {
  containsContactDetails,
  originalValueOffsets,
  redactSpans,
} from "./redact";
import type { Extraction } from "./schemas";

describe("local contact redaction", () => {
  it("masks contact details across hard wraps and clause boundaries while preserving raw evidence", () => {
    const raw =
      "Email contact+web@example.com. Call +1 (415)\r\n555-0123. Use WordPress.";
    const { request, spans } = inspectRequest(raw);
    const { redactedSpans, redactions } = redactSpans(request, spans);

    expect(redactedSpans.map(({ text }) => text)).toEqual([
      "Email [EMAIL]",
      "Call [PHONE]",
      "[PHONE]",
      "Use WordPress",
    ]);
    expect(redactions.map(({ text }) => text)).toEqual([
      "contact+web@example.com",
      "+1 (415)\r\n555-0123",
    ]);
    for (const redaction of redactions)
      expect(redaction.text).toBe(raw.slice(redaction.start, redaction.end));
    expect(
      containsContactDetails(redactedSpans.map(({ text }) => text).join("\n")),
    ).toBe(false);
  });

  it("leaves an explicit ISO deadline intact and rejects partial or whole placeholders as evidence", () => {
    const { request, spans } = inspectRequest(
      "Email x@example.com for 15 pages by 2027-06-21",
    );
    const {
      redactedSpans: [span],
    } = redactSpans(request, spans);
    expect(span.text).toBe("Email [EMAIL] for 15 pages by 2027-06-21");
    expect(originalValueOffsets(span, 6, 13)).toBeNull();
    expect(originalValueOffsets(span, 7, 10)).toBeNull();
    const start = span.text.indexOf("15 pages");
    expect(originalValueOffsets(span, start, start + 8)).toEqual({
      valueStart: 24,
      valueEnd: 32,
    });
  });

  it("keeps dates separate from nearby numbers and masks international digits", () => {
    const raw = "Due 2027-06-21. 15 pages. Call +٩٧١ ٥٠ ١٢٣ ٤٥٦٧.";
    const { request, spans } = inspectRequest(raw);
    const { redactedSpans, redactions } = redactSpans(request, spans);
    expect(redactedSpans.map(({ text }) => text)).toEqual([
      "Due 2027-06-21",
      "15 pages",
      "Call [PHONE]",
    ]);
    expect(redactions.map(({ text }) => text)).toEqual(["+٩٧١ ٥٠ ١٢٣ ٤٥٦٧"]);
  });
});

describe("analysis transport", () => {
  it("sends only redacted span IDs and text and grounds the model response in raw wording", async () => {
    const sendBatch = vi.fn(
      async ([span]: readonly ModelSpan[]): Promise<Extraction[]> => {
        const valueStart = span.text.indexOf("15 pages");
        return [
          {
            spanId: span.id,
            slot: "pages_screens",
            label: "confirmed",
            valueStart,
            valueEnd: valueStart + 8,
            reason: "explicit requirement",
          },
        ];
      },
    );
    const raw = "Email contact@example.com about 15 pages";
    const result = await analyzeRequest(raw, {
      signal: new AbortController().signal,
      sendBatch,
      onProgress: () => {},
    });

    expect(sendBatch.mock.calls[0][0]).toEqual([
      { id: "S1", text: "Email [EMAIL] about 15 pages" },
    ]);
    const item = result.items.find(({ slot }) => slot === "pages_screens");
    expect(item).toMatchObject({
      label: "unclear",
      quote: "15 pages",
      reason: "checker unavailable",
    });
    expect(item?.quote).toBe(raw.slice(item?.start ?? 0, item?.end ?? 0));
    expect(result.details.redactions[0].text).toBe("contact@example.com");
  });

  it("reports 15-span batches and retains local evidence when a batch fails", async () => {
    const filler =
      "The client is describing the project background for reference without a decision";
    const paragraphs = Array.from(
      { length: 30 },
      () => `${filler} ${filler} ${filler}.`,
    );
    paragraphs[16] = `Build 15 pages. ${paragraphs[16]}`;
    const raw = paragraphs.join(" ");
    const updates: (readonly BatchStatus[])[] = [];
    const sendBatch = vi.fn(async (spans: readonly ModelSpan[]) => {
      if (spans[0].id === "S16") throw new Error("Provider unavailable");
      return [];
    });
    const result = await analyzeRequest(raw, {
      signal: new AbortController().signal,
      sendBatch,
      onProgress: (batches) => updates.push(batches),
    });

    expect(sendBatch.mock.calls.map(([spans]) => spans.length)).toEqual([
      15, 15, 1,
    ]);
    expect(updates[0].map(({ status }) => status)).toEqual([
      "pending",
      "pending",
      "pending",
    ]);
    expect(updates.at(-1)?.map(({ status }) => status)).toEqual([
      "analysed",
      "not analysed",
      "analysed",
    ]);
    expect(result.details.batches[1]).toEqual({
      firstSpan: "S16",
      lastSpan: "S30",
      status: "not analysed",
    });
    expect(result.items).toContainEqual(
      expect.objectContaining({
        quote: "15 pages",
        label: "unclear",
        reason: "checker unavailable",
      }),
    );
    expect(result.items.some(({ label }) => label === "confirmed")).toBe(false);
  });

  it("validates each structured row against the exact sent span IDs and lengths", () => {
    const valid = {
      spanId: "S1",
      slot: "pages_screens",
      label: "confirmed",
      valueStart: 0,
      valueEnd: 8,
      reason: "explicit requirement",
    };
    expect(
      validateExtractions(
        {
          items: [
            valid,
            { ...valid, spanId: "S8" },
            { ...valid, valueEnd: 9 },
            { ...valid, valueStart: 8 },
            { ...valid, quote: "invented" },
          ],
        },
        [{ id: "S1", text: "15 pages" }],
      ),
    ).toEqual([valid]);
    expect(() => validateExtractions({ items: "free text" }, [])).toThrow();
  });
});
