import { describe, expect, it } from "vitest";
import { normalizeRequest } from "./normalize";
import { getRawSpanValue, segmentRequest } from "./segment";
import { findVagueTerms } from "./vague";

describe("normalization", () => {
  it("maps folds and contractions back to the raw UTF-16 boundaries", () => {
    const raw = "“Send”   👩🏽‍💻\r\nmañana; client’s assets";
    const request = normalizeRequest(raw);
    expect(request.text).toBe('"Send" 👩🏽‍💻 mañana; client\'s assets');
    expect(request.offsetMap).toHaveLength(request.text.length + 1);
    expect(request.offsetMap.at(0)).toBe(0);
    expect(request.offsetMap.at(-1)).toBe(raw.length);

    const firstSpace = request.text.indexOf(" ");
    expect(
      raw.slice(
        request.offsetMap[firstSpace],
        request.offsetMap[firstSpace + 1],
      ),
    ).toBe("   ");
    const hardWrap = request.text.indexOf(" mañana");
    expect(
      raw.slice(request.offsetMap[hardWrap], request.offsetMap[hardWrap + 1]),
    ).toBe("\r\n");
  });

  it("keeps paragraph breaks, uppercase line starts, and ordinary spaces", () => {
    expect(normalizeRequest("a  b\n\nlower\rUpper\n \nlower again").text).toBe(
      "a  b\n\nlower\nUpper\n \nlower again",
    );
    expect(normalizeRequest("").offsetMap).toEqual([0]);
  });
});

describe("segmentation and quote provenance", () => {
  it("numbers nonempty clauses and preserves raw quotes through folded text", () => {
    const raw =
      "1. Build a “15-page” site\r\nwith custom CRM.\r\n• Deliver 👩🏽‍💻 assets!";
    const request = normalizeRequest(raw);
    const spans = segmentRequest(request);
    expect(spans.map(({ id, text }) => [id, text])).toEqual([
      ["S1", 'Build a "15-page" site with custom CRM'],
      ["S2", "Deliver 👩🏽‍💻 assets"],
    ]);

    for (const span of spans) {
      const value = getRawSpanValue(request, span, 0, span.text.length);
      expect(value).toEqual({
        start: span.rawStart,
        end: span.rawEnd,
        quote: raw.slice(span.rawStart, span.rawEnd),
      });
    }

    const [span] = spans;
    const start = span.text.indexOf('"15-page"');
    const end = span.text.indexOf(" CRM");
    expect(getRawSpanValue(request, span, start, end)?.quote).toBe(
      "“15-page” site\r\nwith custom",
    );
  });

  it("splits conjunctions only when both sides have a verb or number", () => {
    const request = normalizeRequest(
      "Build a site and a blog and also add login plus 2 forms; 5 pages and 15 pages. " +
        "We need a site and the client supplies images.",
    );
    expect(segmentRequest(request).map(({ text }) => text)).toEqual([
      "Build a site and a blog",
      "add login",
      "2 forms",
      "5 pages",
      "15 pages",
      "We need a site",
      "the client supplies images",
    ]);
  });

  it("preserves address, domain, phone and version punctuation inside spans", () => {
    const request = normalizeRequest(
      "Use Next.js 16.5 and send to a.b@example.com. Call +1 (415) 555-0123! 下一步。完成！",
    );
    expect(segmentRequest(request).map(({ text }) => text)).toEqual([
      "Use Next.js 16.5",
      "send to a.b@example.com",
      "Call +1 (415) 555-0123",
      "下一步",
      "完成",
    ]);
    expect(segmentRequest(normalizeRequest(" \n • \n - \n.")).length).toBe(0);
  });

  it("drops invalid offsets and partial emoji graphemes", () => {
    const request = normalizeRequest("Add 👩🏽‍💻 assets");
    const [span] = segmentRequest(request);
    for (const [start, end] of [
      [-1, 2],
      [1, 1],
      [3, 2],
      [2.5, 4],
      [1, Infinity],
      [1, 100],
      [5, 11],
      [4, 6],
    ]) {
      expect(getRawSpanValue(request, span, start, end)).toBeNull();
    }
    expect(getRawSpanValue(request, span, 4, 11)?.quote).toBe("👩🏽‍💻");
  });
});

describe("vague terms", () => {
  it("returns phrase offsets and preserves case and punctuation in the raw wording", () => {
    const text =
      "A modern website ASAP that feels user‑friendly and clean, not modernized or fastidious.";
    expect(
      findVagueTerms(text).map(({ term, start, end }) => [
        term,
        text.slice(start, end),
      ]),
    ).toEqual([
      ["modern", "modern"],
      ["asap", "ASAP"],
      ["user-friendly", "user‑friendly"],
      ["clean", "clean"],
    ]);
  });

  it("can match vague terms without capturing the surrounding concrete phrase", () => {
    const text = "simple 15-page site with custom CRM";
    expect(findVagueTerms(text)).toEqual([
      { term: "simple", start: 0, end: 6 },
    ]);
    expect(findVagueTerms("15-page site with custom CRM")).toEqual([]);
  });
});
