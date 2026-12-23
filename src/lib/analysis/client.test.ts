import { describe, expect, it, vi } from "vitest";
import { analyzeRequest, type BatchStatus } from "./client";
import { inspectRequest } from "./consensus";
import {
  validateExtractions,
  type BatchResponse,
  type ModelSpan,
} from "./protocol";
import {
  containsContactDetails,
  originalValueOffsets,
  redactSpans,
} from "./redact";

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
  it("covers explicit bakery details and surfaces omitted evidence without confirming it", async () => {
    const raw = [
      "Build a modern 5-page WordPress website for a fictional bakery. Launch by March 15.",
      "Pages: Home, About Us, Menu, Gallery, and Contact/Location.",
      "Add a custom cake inquiry form and an embedded Instagram feed and a Google Maps widget.",
      "No online checkout or e-commerce needed. I'll send the photos.",
    ].join("\n");
    const verified = [
      ["pages_screens", "5-page"],
      ["pages_screens", "Home"],
      ["pages_screens", "About Us"],
      ["pages_screens", "Menu"],
      ["pages_screens", "Gallery"],
      ["pages_screens", "Contact/Location"],
      ["constraints_tech", "WordPress"],
      ["deadline", "March 15"],
      ["features", "custom cake inquiry form"],
      ["features", "embedded Instagram feed"],
      ["constraints_tech", "No online checkout or e-commerce needed"],
      ["content_owner", "I'll send the photos"],
    ] as const;
    const review = await analyzeRequest(raw, {
      signal: new AbortController().signal,
      onProgress: () => {},
      sendBatch: async (spans) => ({
        checkerMode: "required",
        items: verified.flatMap(([slot, quote]) => {
          const span = spans.find(({ text }) => text.includes(quote));
          if (!span) return [];
          const valueStart = span.text.indexOf(quote);
          return [
            {
              slot,
              spanId: span.id,
              valueStart,
              valueEnd: valueStart + quote.length,
              label: "confirmed",
              reason: "explicit requirement",
              supported: "yes",
            },
          ];
        }),
      }),
    });
    for (const [, quote] of verified) {
      const item = review.items.find((candidate) => candidate.quote === quote);
      expect(item?.label, quote).toBe("confirmed");
      expect(raw.slice(item!.start!, item!.end!)).toBe(quote);
    }
    expect(review.details.incompleteExtraction).toBe(true);
    expect(review.items).toContainEqual(
      expect.objectContaining({
        quote: "Google Maps widget",
        label: "unclear",
      }),
    );
  });

  it("paces batches and retries a temporary quota refusal without retrying hard limits", async () => {
    vi.useFakeTimers();
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(
        Response.json(
          { error: "AI limit reached. Showing pattern-rules result." },
          { status: 429, headers: { "Retry-After": "2" } },
        ),
      )
      .mockResolvedValueOnce(
        Response.json({ checkerMode: "required", items: [] }),
      )
      .mockResolvedValueOnce(
        Response.json(
          { error: "Daily request limit reached. Please try again tomorrow." },
          { status: 429, headers: { "Retry-After": "600" } },
        ),
      );
    vi.stubGlobal("fetch", fetch);
    try {
      const onProgress = vi.fn();
      const raw = `${"Background ".repeat(100)}. ${"Context ".repeat(150)}.`;
      const result = analyzeRequest(raw, {
        signal: new AbortController().signal,
        onProgress,
      });
      await vi.advanceTimersByTimeAsync(1999);
      expect(fetch).toHaveBeenCalledTimes(1);
      expect(onProgress.mock.lastCall?.[0][0].status).toBe("waiting for quota");
      await vi.advanceTimersByTimeAsync(1);
      expect(fetch).toHaveBeenCalledTimes(3);
      expect(fetch.mock.calls[0][1].body).toBe(fetch.mock.calls[1][1].body);
      expect(
        (await result).details.batches.map(({ status }) => status),
      ).toEqual(["analysed", "not analysed"]);
    } finally {
      vi.unstubAllGlobals();
      vi.useRealTimers();
    }
  });

  it.each(["empty", "partial"] as const)(
    "keeps omitted bakery evidence Unclear after a successful %s extraction",
    async (mode) => {
      const raw =
        "Build a modern 5-page WordPress website for a bakery. Launch by March 15.";
      const review = await analyzeRequest(raw, {
        signal: new AbortController().signal,
        onProgress: () => {},
        sendBatch: async ([span]) => {
          const start = span.text.indexOf("5-page");
          return {
            checkerMode: "required",
            items:
              mode === "empty"
                ? []
                : [
                    {
                      spanId: span.id,
                      slot: "pages_screens",
                      label: "confirmed",
                      valueStart: start,
                      valueEnd: start + 6,
                      reason: "explicit requirement",
                      supported: "yes",
                    },
                  ],
          };
        },
      });
      expect(review.details.incompleteExtraction).toBe(true);
      for (const [quote, label] of [
        ["5-page", mode === "empty" ? "unclear" : "confirmed"],
        ["WordPress", "unclear"],
        ["March 15", "unclear"],
      ]) {
        const item = review.items.find(
          (candidate) => candidate.quote === quote,
        );
        expect(item?.label).toBe(label);
        expect(raw.slice(item?.start ?? 0, item?.end ?? 0)).toBe(quote);
      }
    },
  );

  it("sends only redacted span IDs and text and grounds the model response in raw wording", async () => {
    const sendBatch = vi.fn(
      async ([span]: readonly ModelSpan[]): Promise<BatchResponse> => {
        const valueStart = span.text.indexOf("15 pages");
        return {
          checkerMode: "required",
          items: [
            {
              spanId: span.id,
              slot: "pages_screens",
              label: "confirmed",
              valueStart,
              valueEnd: valueStart + 8,
              reason: "explicit requirement",
              supported: "yes",
            },
          ],
        };
      },
    );
    const raw = "For contact@example.com, build 15 pages";
    const result = await analyzeRequest(raw, {
      signal: new AbortController().signal,
      sendBatch,
      onProgress: () => {},
    });

    expect(sendBatch.mock.calls[0][0]).toEqual([
      { id: "S1", text: "For [EMAIL], build 15 pages" },
    ]);
    const item = result.items.find(({ slot }) => slot === "pages_screens");
    expect(item).toMatchObject({
      label: "confirmed",
      quote: "15 pages",
    });
    expect(item?.quote).toBe(raw.slice(item?.start ?? 0, item?.end ?? 0));
    expect(result.details.redactions[0].text).toBe("contact@example.com");
  });

  it("reports byte-sized batches and retains local evidence when a batch fails", async () => {
    const filler =
      "The client is describing the project background for reference without a decision";
    const paragraphs = Array.from(
      { length: 30 },
      () => `${filler} ${filler} ${filler}.`,
    );
    paragraphs[16] = `Build 15 pages. ${paragraphs[16]}`;
    const raw = paragraphs.join(" ");
    const updates: (readonly BatchStatus[])[] = [];
    const sendBatch = vi.fn(
      async (spans: readonly ModelSpan[]): Promise<BatchResponse> => {
        if (spans[0].id === "S16") throw new Error("Provider unavailable");
        return { checkerMode: "required", items: [] };
      },
    );
    const result = await analyzeRequest(raw, {
      signal: new AbortController().signal,
      sendBatch,
      onProgress: (batches) => updates.push(batches),
    });

    expect(sendBatch.mock.calls.map(([spans]) => spans.length)).toEqual([
      5, 5, 5, 6, 5, 5,
    ]);
    expect(updates[0].map(({ status }) => status)).toEqual([
      "pending",
      "pending",
      "pending",
      "pending",
      "pending",
      "pending",
    ]);
    expect(updates.at(-1)?.map(({ status }) => status)).toEqual([
      "analysed",
      "analysed",
      "analysed",
      "not analysed",
      "analysed",
      "analysed",
    ]);
    expect(result.details.batches[3]).toEqual({
      firstSpan: "S16",
      lastSpan: "S21",
      status: "not analysed",
      failedStage: "extractor",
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

  it.each([
    ["required", "no", "15 pages", "unclear"],
    ["required", "partial", "15 pages", "unclear"],
    ["required", "unavailable", "15 pages", "unclear"],
    ["required", "not-run", "15 pages", "unclear"],
    ["off", "not-run", "15 pages", "confirmed"],
    ["off", "not-run", "many pages", "unclear"],
  ] as const)(
    "uses checker mode %s and verdict %s for %s",
    async (checkerMode, supported, phrase, label) => {
      const result = await analyzeRequest(`Build ${phrase}`, {
        signal: new AbortController().signal,
        onProgress: () => {},
        sendBatch: async () => ({
          checkerMode,
          items: [
            {
              spanId: "S1",
              slot: "pages_screens",
              label: "confirmed",
              valueStart: 6,
              valueEnd: 6 + phrase.length,
              reason: "explicit requirement",
              supported,
            },
          ],
        }),
      });

      expect(result.details.checkerMode).toBe(checkerMode);
      const item = result.items.find(({ quote }) => quote === phrase);
      expect(item?.label).toBe(label);
      if (
        checkerMode === "required" &&
        (supported === "unavailable" || supported === "not-run")
      ) {
        expect(result.details.batches[0]).toMatchObject({
          status: "not analysed",
          failedStage: "checker",
        });
        expect(item?.reason).toBe("checker unavailable");
      }
    },
  );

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
