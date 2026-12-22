import { describe, expect, it } from "vitest";
import {
  checkSchema,
  extractionSchema,
  fieldSchema,
  itemSchema,
} from "./schemas";

const extraction = {
  spanId: "S1",
  slot: "pages_screens",
  label: "confirmed",
  valueStart: 0,
  valueEnd: 8,
  reason: "explicit requirement",
};

const item = {
  id: "I1",
  slot: "pages_screens",
  label: "confirmed",
  spanId: "S1",
  start: 0,
  end: 8,
  quote: "15 pages",
  value: "15 pages",
  reason: "Explicit page count",
  verdicts: { extractor: "confirmed", checker: "yes", rules: "concrete" },
};

describe("provider schemas", () => {
  it("accepts known slots, span ID syntax, and enumerated verdicts", () => {
    expect(extractionSchema.parse(extraction)).toEqual(extraction);
    expect(checkSchema.parse({ itemId: "I1", supported: "partial" })).toEqual({
      itemId: "I1",
      supported: "partial",
    });
  });

  it("rejects model-authored quotes and invalid fields", () => {
    for (const change of [
      { quote: "unverified text" },
      { spanId: "S0" },
      { label: "missing" },
      { slot: "payment" },
      { valueStart: -1 },
      { valueEnd: 0 },
    ]) {
      expect(
        extractionSchema.safeParse({ ...extraction, ...change }).success,
      ).toBe(false);
    }
    expect(
      checkSchema.safeParse({ itemId: "I1", supported: true }).success,
    ).toBe(false);
  });
});

describe("review schemas", () => {
  it("requires a raw range and quote for confirmed and unclear items", () => {
    expect(itemSchema.parse(item)).toEqual(item);
    expect(
      itemSchema.safeParse({ ...item, label: "unclear", value: null }).success,
    ).toBe(true);
    expect(
      itemSchema.safeParse({ ...item, label: "unclear", quote: null }).success,
    ).toBe(false);
    expect(itemSchema.safeParse({ ...item, end: 5 }).success).toBe(false);
  });

  it("requires missing items to have no quote, value, or offsets", () => {
    expect(itemSchema.safeParse({ ...item, label: "missing" }).success).toBe(
      false,
    );
    expect(
      itemSchema.safeParse({
        ...item,
        label: "missing",
        spanId: null,
        start: null,
        end: null,
        quote: null,
        value: null,
        verdicts: {
          extractor: "not-run",
          checker: "not-run",
          rules: "not-run",
        },
      }).success,
    ).toBe(true);
  });

  it("validates all three edit origins", () => {
    expect(
      fieldSchema.safeParse({
        text: "15 pages",
        origin: "confirmed",
        itemIds: ["I1"],
      }).success,
    ).toBe(true);
    expect(
      fieldSchema.safeParse({
        text: "To be confirmed",
        origin: "tbc",
        itemIds: [],
      }).success,
    ).toBe(true);
    expect(
      fieldSchema.safeParse({
        text: "15 pages",
        origin: "user-edited",
        itemIds: [],
      }).success,
    ).toBe(true);
    expect(
      fieldSchema.safeParse({
        text: "15 pages",
        origin: "model-generated",
        itemIds: [],
      }).success,
    ).toBe(false);
  });
});
