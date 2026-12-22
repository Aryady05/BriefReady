import type { NormalizedRequest } from "./normalize";
import type { Span } from "./segment";

const emailAddress =
  /(?<![\p{L}\p{N}.!#$%&'*+/=?^_`{|}~-])(?:"[^"\n]+"|[\p{L}\p{N}.!#$%&'*+/=?^_`{|}~-]+)\s*@\s*(?:[\p{L}\p{N}][\p{L}\p{N}-]*\.)+(?:xn--[a-z\d-]{2,}|\p{L}{2,})(?![\p{L}\p{N}-])/giu;
const phoneNumber =
  /(?<![\p{L}\p{N}])(?:\+?\p{Nd}|\(\s*\p{Nd})[\p{Nd}\p{Zs}\t\n()./\-–]{4,}\p{Nd}(?:[ \t]*(?:ext\.?|x|#)[ \t]*\p{Nd}+)?(?![\p{L}\p{N}])/giu;
const numericDate =
  /(?<![\p{L}\p{N}+-])(?:\d{4}[-/.](?:0?[1-9]|1[0-2])[-/.](?:0?[1-9]|[12]\d|3[01])|(?:0?[1-9]|[12]\d|3[01])[-/.](?:0?[1-9]|[12]\d|3[01])[-/.](?:\d{4}|\d{2}))(?![\p{L}\p{N}-])/gu;

export type RedactionKind = "email" | "phone";

interface RedactionRange {
  kind: RedactionKind;
  start: number;
  end: number;
}

export interface Redaction extends RedactionRange {
  text: string;
}

interface Replacement {
  modelStart: number;
  modelEnd: number;
  originalEnd: number;
}

export interface RedactedSpan {
  id: string;
  text: string;
  replacements: readonly Replacement[];
}

function findRedactions(text: string): RedactionRange[] {
  const emails = [...text.matchAll(emailAddress)].map((match) => ({
    kind: "email" as const,
    start: match.index,
    end: match.index + match[0].length,
  }));

  const searchable = text.replaceAll(numericDate, (date) =>
    "X".repeat(date.length),
  );
  const phones = [...searchable.matchAll(phoneNumber)].flatMap((match) => {
    const phone = match[0];
    const start = match.index;
    const end = start + phone.length;
    if ((phone.match(/\p{Nd}/gu)?.length ?? 0) < 7) return [];
    if (emails.some((email) => start < email.end && email.start < end))
      return [];
    return [{ kind: "phone" as const, start, end }];
  });

  return [...emails, ...phones].sort((a, b) => a.start - b.start);
}

export function redactSpans(
  request: NormalizedRequest,
  spans: readonly Span[],
) {
  // Search the entire request so a phone split over several clauses is still masked.
  const ranges = findRedactions(request.text);
  const redactions: Redaction[] = ranges.map(({ kind, start, end }) => {
    const rawStart = request.offsetMap[start];
    const rawEnd = request.offsetMap[end];
    return {
      kind,
      start: rawStart,
      end: rawEnd,
      text: request.raw.slice(rawStart, rawEnd),
    };
  });

  const redactedSpans: RedactedSpan[] = spans.map((span) => {
    const replacements: Replacement[] = [];
    let text = "";
    let cursor = 0;

    for (const range of ranges) {
      const start =
        Math.max(range.start, span.normalizedStart) - span.normalizedStart;
      const end =
        Math.min(range.end, span.normalizedEnd) - span.normalizedStart;
      if (start >= end) continue;
      text += span.text.slice(cursor, start);
      const modelStart = text.length;
      text += range.kind === "email" ? "[EMAIL]" : "[PHONE]";
      replacements.push({
        modelStart,
        modelEnd: text.length,
        originalEnd: end,
      });
      cursor = end;
    }

    return { id: span.id, text: text + span.text.slice(cursor), replacements };
  });

  return { redactedSpans, redactions };
}

export function originalValueOffsets(
  span: RedactedSpan,
  valueStart: number,
  valueEnd: number,
) {
  if (
    !Number.isInteger(valueStart) ||
    !Number.isInteger(valueEnd) ||
    valueStart < 0 ||
    valueStart >= valueEnd ||
    valueEnd > span.text.length
  )
    return null;

  let offset = 0;
  for (const replacement of span.replacements) {
    if (valueStart < replacement.modelEnd && replacement.modelStart < valueEnd)
      return null;
    if (replacement.modelEnd <= valueStart)
      offset = replacement.originalEnd - replacement.modelEnd;
  }

  return { valueStart: valueStart + offset, valueEnd: valueEnd + offset };
}

export function containsContactDetails(text: string): boolean {
  return findRedactions(text).length > 0;
}
