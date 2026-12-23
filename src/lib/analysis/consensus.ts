import { normalizeRequest } from "./normalize";
import type { CheckerMode } from "./protocol";
import { generateQuestions, type VagueFlag } from "./questions";
import { dateIllustrations, evaluateRules, inspectSpanRules } from "./rules";
import type { Extraction, Item } from "./schemas";
import { getRawSpanValue, segmentRequest, type Span } from "./segment";
import { SLOTS } from "./slots";

type Verdicts = Item["verdicts"];

export function decideConsensus(
  verdicts: Verdicts,
  checkerMode: CheckerMode = "required",
): Pick<Item, "label" | "reason"> {
  const { extractor, checker, rules } = verdicts;
  if (
    extractor === "unavailable" ||
    (checkerMode === "required" &&
      (checker === "unavailable" || checker === "not-run"))
  ) {
    return { label: "unclear", reason: "checker unavailable" };
  }
  if (rules === "vague")
    return { label: "unclear", reason: "The value contains vague wording." };
  if (extractor !== "confirmed")
    return {
      label: "unclear",
      reason: "The extractor did not find a specific requirement.",
    };
  if (checkerMode === "required" && checker !== "yes") {
    return {
      label: "unclear",
      reason:
        checker === "partial"
          ? "The checker found partial support."
          : "The checker found no support for this slot.",
    };
  }
  if (rules !== "concrete")
    return {
      label: "unclear",
      reason: "No concrete pattern supports this value for the slot.",
    };

  return {
    label: "confirmed",
    reason:
      checkerMode === "off"
        ? "The extractor and local pattern agree. The checker is off."
        : "The extractor, checker, and local pattern agree.",
  };
}

export function inspectRequest(raw: string, maxSpanBytes?: number) {
  const request = normalizeRequest(raw);
  const spans = segmentRequest(request, maxSpanBytes);
  const isIllustrativeDate = dateIllustrations(request.text);
  const rules = new Map(
    spans.map((span) => [span.id, inspectSpanRules(span, isIllustrativeDate)]),
  );

  for (const [index, span] of spans.entries()) {
    const previous = spans[index - 1];
    if (!previous || !/\bbetween\s+\d[^,;]*$/iu.test(previous.text)) continue;
    const separator = request.text.slice(
      previous.normalizedEnd,
      span.normalizedStart,
    );
    if (/^\s+and\s+$/iu.test(separator)) {
      const result = rules.get(span.id);
      if (result)
        result.concrete = result.concrete.filter(
          (match) => match.slot !== "pages_screens",
        );
    }
  }

  return { request, spans, rules };
}

export type Inspection = ReturnType<typeof inspectRequest>;
export type GroundingInput = Omit<Extraction, "reason" | "label"> & {
  label: Verdicts["extractor"];
};

interface Candidate extends Pick<Item, "id" | "slot"> {
  spanId: string;
  start: number;
  end: number;
  quote: string;
  value: string;
  valueStart: number;
  valueEnd: number;
  extractor: Verdicts["extractor"];
  rules: Verdicts["rules"];
}

export function groundExtractions(
  inspection: Inspection,
  extractions: readonly GroundingInput[],
): Candidate[] {
  const spans = new Map(inspection.spans.map((span) => [span.id, span]));
  const candidates = new Map<string, Candidate>();

  for (const { spanId, slot, label, valueStart, valueEnd } of extractions) {
    const span = spans.get(spanId);
    const rules = inspection.rules.get(spanId);
    if (!span || !rules) continue;
    const evidence = getRawSpanValue(
      inspection.request,
      span,
      valueStart,
      valueEnd,
    );
    if (!evidence || !evidence.quote.trim()) continue;

    const phrase = span.text.slice(valueStart, valueEnd).trim();
    if (
      rules.vague.some(
        ({ start, end }) => span.text.slice(start, end) === phrase,
      )
    )
      continue;

    const key = `${spanId}:${slot}:${evidence.start}:${evidence.end}`;
    const duplicate = candidates.get(key);
    if (duplicate) {
      if (
        label === "unavailable" ||
        (label === "unclear" && duplicate.extractor === "confirmed")
      )
        duplicate.extractor = label;
      continue;
    }

    candidates.set(key, {
      id: `I${candidates.size + 1}`,
      slot,
      spanId,
      ...evidence,
      value: evidence.quote,
      valueStart,
      valueEnd,
      extractor: label,
      rules: evaluateRules(rules, { slot, start: valueStart, end: valueEnd }),
    });
  }

  return [...candidates.values()];
}

export function patternFallback(
  inspection: Inspection,
  spans: readonly Span[],
): GroundingInput[] {
  return spans.flatMap((span) =>
    (inspection.rules.get(span.id)?.concrete ?? []).map((match) => ({
      spanId: span.id,
      slot: match.slot,
      label: "unavailable",
      valueStart: match.start,
      valueEnd: match.end,
    })),
  );
}

function conflictWith(item: Item, other: Item): Item {
  return {
    ...item,
    label: "unclear",
    reason: `conflicts with item ${other.id}`,
  };
}

function resolveDeadlineConflicts(
  inspection: Inspection,
  items: readonly Item[],
): Item[] {
  const spans = new Map(inspection.spans.map((span) => [span.id, span]));
  const dates = items.flatMap((item) => {
    if (
      item.slot !== "deadline" ||
      item.label !== "confirmed" ||
      item.spanId === null
    )
      return [];
    const span = spans.get(item.spanId);
    if (!span) return [];
    const matches = inspection.rules.get(span.id)?.concrete.filter((match) => {
      if (!match.date || item.start === null || item.end === null) return false;
      const start =
        inspection.request.offsetMap[span.normalizedStart + match.start];
      const end =
        inspection.request.offsetMap[span.normalizedStart + match.end];
      return item.start <= start && end <= item.end;
    });
    if (matches?.length !== 1 || !matches[0].date) return [];
    const [match] = matches;
    const context = span.text.slice(0, match.start);
    const target = context
      .replace(
        /\b(?:by|is|on|for|due|date|deadline|must|be|will|should|the|a|our|to|no|later|than)\b/giu,
        " ",
      )
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, " ")
      .trim();
    return [{ item, date: matches[0].date, target }];
  });
  const conflicts = new Map<string, Item>();
  for (const entry of dates) {
    const other = dates.find(
      (candidate) =>
        candidate.target === entry.target &&
        (candidate.date.month !== entry.date.month ||
          candidate.date.day !== entry.date.day ||
          (candidate.date.year !== null &&
            entry.date.year !== null &&
            candidate.date.year !== entry.date.year)),
    );
    if (other)
      conflicts.set(entry.item.id, conflictWith(entry.item, other.item));
  }
  return items.map((item) => conflicts.get(item.id) ?? item);
}

function resolvePageCountConflicts(
  inspection: Inspection,
  items: readonly Item[],
): Item[] {
  // Use existing asserted rule matches, not model ranges, to discover opposing
  // counts. This can only demote evidence; it never repairs or confirms a range.
  const evidence = inspection.spans.flatMap((span) =>
    (inspection.rules.get(span.id)?.concrete ?? []).flatMap((hit) => {
      if (hit.slot !== "pages_screens") return [];
      const text = span.text.slice(hit.start, hit.end);
      const count = /^(\d+)[ -]+(page|screen)s?$/iu.exec(text);
      if (!count) return [];
      const raw = getRawSpanValue(inspection.request, span, hit.start, hit.end);
      if (!raw) return [];
      const matches = items.filter(
        (candidate) =>
          candidate.slot === hit.slot &&
          candidate.spanId === span.id &&
          candidate.start !== null &&
          candidate.end !== null &&
          candidate.start < raw.end &&
          raw.start < candidate.end,
      );
      const source: Item = {
        id: `count-${span.id}-${hit.start}`,
        slot: hit.slot,
        spanId: span.id,
        ...raw,
        value: raw.quote,
        label: "unclear",
        reason: "The count needs confirmation.",
        verdicts: {
          extractor: "not-run",
          checker: "not-run",
          rules: "concrete",
        },
      };
      return (matches.length ? matches : [source]).map((item) => ({
        item,
        source,
        unit: count[2].toLowerCase(),
        value: count[1].replace(/^0+(?=\d)/u, ""),
      }));
    }),
  );

  const conflicts = new Map<string, Item>();
  for (const entry of evidence) {
    const other = evidence.find(
      (candidate) =>
        candidate.unit === entry.unit &&
        candidate.value !== entry.value &&
        (candidate.item.label === "confirmed" ||
          entry.item.label === "confirmed"),
    );
    if (!other) continue;
    const opposingItem =
      other.item.id === entry.item.id ? other.source : other.item;
    conflicts.set(entry.item.id, conflictWith(entry.item, opposingItem));
    if (opposingItem === other.source)
      conflicts.set(opposingItem.id, conflictWith(opposingItem, entry.item));
  }
  return [
    ...items.map((item) => conflicts.get(item.id) ?? item),
    ...[...conflicts.values()].filter(
      (item) => !items.some((existing) => existing.id === item.id),
    ),
  ];
}

export function computeMissing(items: readonly Item[]): Item[] {
  const present = new Set(
    items.filter((item) => item.label !== "missing").map((item) => item.slot),
  );
  return SLOTS.filter((slot) => !present.has(slot)).map((slot) => ({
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
}

function getVagueFlags(inspection: Inspection): VagueFlag[] {
  const flags: VagueFlag[] = [];
  for (const span of inspection.spans) {
    for (const { term, slot, start, end } of inspection.rules.get(span.id)
      ?.vague ?? []) {
      const evidence = getRawSpanValue(inspection.request, span, start, end);
      if (!evidence) continue;
      flags.push({
        term,
        item: {
          id: `vague-${span.id}-${start}`,
          slot,
          label: "unclear",
          spanId: span.id,
          ...evidence,
          value: evidence.quote,
          reason: "The wording needs a concrete definition.",
          verdicts: {
            extractor: "not-run",
            checker: "not-run",
            rules: "vague",
          },
        },
      });
    }
  }
  return flags;
}

export function assembleReview(
  inspection: Inspection,
  candidates: readonly Candidate[],
  checkerVerdicts: ReadonlyMap<string, Verdicts["checker"]>,
  checkerMode: CheckerMode = "required",
) {
  const items = resolveDeadlineConflicts(
    inspection,
    resolvePageCountConflicts(
      inspection,
      candidates.map(
        ({ id, slot, spanId, start, end, quote, value, extractor, rules }) => {
          const checker =
            checkerMode === "off"
              ? "not-run"
              : (checkerVerdicts.get(id) ?? "not-run");
          const verdicts = { extractor, checker, rules };
          return {
            id,
            slot,
            spanId,
            start,
            end,
            quote,
            value,
            verdicts,
            ...decideConsensus(verdicts, checkerMode),
          };
        },
      ),
    ),
  );
  // Vague modifiers are review flags. They do not fill their associated slots.
  const flags = getVagueFlags(inspection);
  const missing = computeMissing(items);
  return {
    raw: inspection.request.raw,
    items: [...items, ...flags.map(({ item }) => item), ...missing],
    questions: generateQuestions([...items, ...missing], flags),
  };
}
