import type { NormalizedRequest } from "./normalize";

export interface Span {
  id: string;
  text: string;
  normalizedStart: number;
  normalizedEnd: number;
  rawStart: number;
  rawEnd: number;
}

const clauseBreak =
  /^[\t ]*(?:[-*+]|\d+[.)]|\(\d+\))[\t ]+|[•‣◦▪]|\n|[。！？；]|[.!?…]+(?=\s|$)|;/gmu;
const conjunction = /(?<=[\t ])(?:and(?:[ \t]+also)?|also|plus)(?=[\t ])/giu;
const number = /\p{N}/u;
const verbs =
  "accept|add|agree|approve|assign|be|build|buy|change|complete|connect|create|deliver|deploy|design|develop|display|enable|finish|give|has|have|host|include|install|integrate|is|launch|load|make|meet|migrate|need|own|pay|provide|receive|redesign|remove|replace|require|run|save|send|set|ship|show|sign|supply|support|test|update|use|want|work|write";
const inflectedVerbs =
  "accepts|adds|approves|builds|built|creates|delivers|designs|develops|displays|enables|has|hosts|includes|integrates|loads|makes|needs|owns|provides|requires|sends|shows|supplies|supports|uses|wants|works|writes";
const subject =
  "i|we|you|he|she|it|they|(?:the |our |your )?(?:client|team|site|app|website|builder)";
const clauseVerb = new RegExp(
  `^(?:please[ \\t]+)?(?:then[ \\t]+)?(?:(?:${subject})[ \\t]+)?(?:${verbs}|${inflectedVerbs})\\b`,
  "iu",
);
const modalVerb = new RegExp(
  `\\b(?:must|should|will|can|could|would)\\s+(?:${verbs})\\b`,
  "iu",
);
const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });

function hasVerbOrNumber(phrase: string): boolean {
  return (
    number.test(phrase) ||
    clauseVerb.test(phrase.trimStart()) ||
    modalVerb.test(phrase)
  );
}

export function segmentRequest(request: NormalizedRequest): Span[] {
  const { text, offsetMap } = request;
  const spans: Span[] = [];

  function addSpan(start: number, end: number) {
    const untrimmed = text.slice(start, end);
    const value = untrimmed.trim();
    if (!value) return;

    const normalizedStart =
      start + untrimmed.length - untrimmed.trimStart().length;
    const normalizedEnd = normalizedStart + value.length;
    spans.push({
      id: `S${spans.length + 1}`,
      text: value,
      normalizedStart,
      normalizedEnd,
      rawStart: offsetMap[normalizedStart],
      rawEnd: offsetMap[normalizedEnd],
    });
  }

  function addClause(start: number, end: number) {
    const connectors = [...text.slice(start, end).matchAll(conjunction)];
    let spanStart = start;

    for (const [index, connector] of connectors.entries()) {
      const connectorStart = start + connector.index;
      const connectorEnd = connectorStart + connector[0].length;
      const next = connectors[index + 1];
      const rightEnd = next ? start + next.index : end;

      if (
        hasVerbOrNumber(text.slice(spanStart, connectorStart)) &&
        hasVerbOrNumber(text.slice(connectorEnd, rightEnd))
      ) {
        addSpan(spanStart, connectorStart);
        spanStart = connectorEnd;
      }
    }

    addSpan(spanStart, end);
  }

  let cursor = 0;
  for (const delimiter of text.matchAll(clauseBreak)) {
    addClause(cursor, delimiter.index);
    cursor = delimiter.index + delimiter[0].length;
  }
  addClause(cursor, text.length);
  return spans;
}

export function getRawSpanValue(
  request: NormalizedRequest,
  span: Span,
  valueStart: number,
  valueEnd: number,
): { start: number; end: number; quote: string } | null {
  if (
    !Number.isInteger(valueStart) ||
    !Number.isInteger(valueEnd) ||
    valueStart < 0 ||
    valueStart >= valueEnd ||
    valueEnd > span.text.length
  ) {
    return null;
  }

  const segments = graphemes.segment(span.text);
  if (
    segments.containing(valueStart)?.index !== valueStart ||
    (valueEnd < span.text.length &&
      segments.containing(valueEnd)?.index !== valueEnd)
  ) {
    return null;
  }

  const start = request.offsetMap[span.normalizedStart + valueStart];
  const end = request.offsetMap[span.normalizedStart + valueEnd];
  return { start, end, quote: request.raw.slice(start, end) };
}
