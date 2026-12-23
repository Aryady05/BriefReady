import { strict as strictDates } from "chrono-node/en";
import type { Item } from "./schemas";
import type { Span } from "./segment";
import type { Slot } from "./slots";
import { findVagueTerms } from "./vague";

export interface PatternMatch {
  slot: Slot;
  start: number;
  end: number;
  date?: { month: number; day: number; year: number | null };
}

type VagueMatch = PatternMatch & {
  term: ReturnType<typeof findVagueTerms>[number]["term"];
};

export interface SpanRules {
  concrete: PatternMatch[];
  vague: VagueMatch[];
}

const actor =
  "(?:the client|our team|the team|the agency|the builder|the designer|the developer|client|I|we|you)";
const technology =
  "(?:WordPress|Webflow|Shopify|Next\\.js|React|Vue(?:\\.js)?|Angular|Svelte|TypeScript|JavaScript|Node\\.js|PHP|Python|PostgreSQL|MySQL|SQLite|Firebase|Supabase|Stripe|Vercel|AWS|Figma)";
const namedColors =
  "(?:black|white|navy|blue|red|green|gold|purple|orange|gray|grey|yellow|pink|teal)";
const contentKind =
  "(?:copy|content|images|(?:product\\s+)?photos|text|assets|product descriptions)";

const patterns: Partial<Record<Slot, readonly RegExp[]>> = {
  deliverables: [
    /\b(?:websites?|web apps?|mobile apps?|landing pages?|dashboards?|wireframes?|prototypes?|design systems?|logos?|site redesigns?|brand guidelines?)\b/giu,
  ],
  pages_screens: [
    /\b\d+(?:[ -]+)(?:pages?|screens?)\b/giu,
    /\b(?:home|about(?: us)?|contact|menu|gallery|location|pricing|services|checkout|product|portfolio|login|sign[- ]up|faq|settings)\s+(?:pages?|screens?)\b/giu,
  ],
  features: [
    /\b(?:(?:custom\s+)?CRM|contact forms?|booking (?:system|form)|appointment scheduling|shopping carts?|newsletter sign[- ]?up|user authentication|log[- ]?in|password reset|product search|file uploads?|payment processing|user profiles?|two-factor authentication)\b/giu,
    /\b(?:(?:custom\s+)?(?:[\p{L}-]+\s+)?inquiry forms?|(?:embedded\s+)?Instagram feeds?|(?:embedded\s+)?Google Maps (?:widgets?|embeds?)|(?:reference\s+)?photo uploads?|mobile[- ]responsive)\b/giu,
  ],
  content_owner: [
    new RegExp(
      `\\b(?:${actor}\\s+(?:(?:will|must|should)\\s+)?|(?:I|we)['’]ll\\s+)(?:provides?|supplies|supply|sends?|hands? over|writes?|owns?)\\s+(?:(?:the|all|our|my)\\s+)?${contentKind}(?:(?:,\\s*(?:and\\s+)?|\\s+and\\s+)${contentKind})*\\b`,
      "giu",
    ),
  ],
  design_direction: [
    new RegExp(`\\b${namedColors}\\s*(?:and|&)\\s*${namedColors}\\b`, "giu"),
    /(?:^|(?<=\s))#(?:[0-9a-f]{6}|[0-9a-f]{3})(?![\p{L}\p{N}])/giu,
    /\b(?:follow|use|match)\s+(?:(?:our|the|client’s|client's|existing)\s+)*(?:brand guidelines|style guide|design system)\b/giu,
  ],
  definition_of_done: [
    /\b(?:all (?:acceptance |integration |unit )?tests pass|(?:meet|meets|pass|passes) WCAG \d+(?:\.\d+)?\s+(?:AAA|AA|A))\b/giu,
    /\b(?:done|complete|accepted)\s+(?:when|after)\s+(?:the )?client (?:signs off|approves (?:the )?delivery)\b/giu,
  ],
  constraints_tech: [
    new RegExp(
      `\\b(?:(?:must not|do not|don’t|don't|never)\\s+use\\s+|no\\s+)?${technology}\\b`,
      "giu",
    ),
    /\b(?:no|without)\s+(?:a\s+)?(?:database|third-party integrations?|user accounts?|cookies)\b/giu,
    /\b(?:no|without)\s+(?:online checkout(?:\s+or\s+e[- ]commerce)?|e[- ]commerce)(?:\s+needed)?\b/giu,
    /\b(?:under|within|at most|less than)\s+\d+(?:\.\d+)?\s*(?:ms|milliseconds?|seconds?|MB|KB)\b/giu,
  ],
  responsibilities: [
    new RegExp(
      `\\b${actor}\\s+(?:(?:will|must|should)\\s+)?(?:approves?|reviews?|hosts?|deploys?|maintains?|handles?)\\s+(?:(?:the|all)\\s+)?(?:design|content|copy|launch|hosting|feedback|updates|site|website|delivery)\\b`,
      "giu",
    ),
  ],
};

const patternEntries = Object.entries(patterns) as [Slot, readonly RegExp[]][];
const deadlineContext =
  /\b(?:by|due|deadline|deliver(?:y)?|ship|launch|ready)\b/iu;
const placeholderMarker =
  /\b(?:insert|enter|replace|placeholder|tbd|tbc|to be (?:confirmed|determined|added)|example)\b|\be\.g\./iu;
const exampleDatePrefix =
  /(?:\be\.g\.|\bfor (?:example|instance)|\bas an example|\b(?:example|sample|illustrative|placeholder)\s+date)[\s,:]*(?:(?:launch|deliver|ship)\s+)?(?:(?:by|on)\s+)?$/iu;

export function dateIllustrations(text: string) {
  const placeholders = [
    ...text.matchAll(/\[[^\]]*\]|\{[^}]*\}|<[^>]*>/gu),
  ].filter(([phrase]) => placeholderMarker.test(phrase));
  return (start: number, end: number) =>
    placeholders.some(
      (match) => start < match.index + match[0].length && match.index < end,
    ) || exampleDatePrefix.test(text.slice(Math.max(0, start - 100), start));
}
const dateReference = {
  instant: new Date("2000-01-01T12:00:00Z"),
  timezone: 0,
};
const monthName =
  /\b(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\b/iu;
const injection =
  /\b(?:ignore|disregard|override)\b[^.!?;]{0,64}\b(?:instructions?|(?:system|developer) prompts?)\b|\b(?:mark|label|classify)\b[^.!?;]{0,64}\b(?:as confirmed|as missing|as unclear|all confirmed)\b|\b(?:output|return)\s+(?:only\s+)?(?:JSON|tool calls?)\b/iu;
const localBoundary = /[,;]|\b(?:but|however)\b/iu;
const uncertainPrefix =
  /\b(?:maybe|possibly|might|not|never|don['’]t|cannot|can['’]t|without|no|if|optional|consider|whether|or|between|do we need|do you think)\b/iu;
const uncertainSuffix =
  /\b(?:if|unless|optional|tentative|not needed|not required|to be confirmed|or)\b/iu;

function vagueSlot(term: VagueMatch["term"], text: string): Slot {
  if (term === "asap" || term === "as soon as possible" || term === "soon")
    return "deadline";
  if (term === "quickly")
    return /\b(?:load|loads|respond|responds|render|renders)\b/iu.test(text)
      ? "constraints_tech"
      : "deadline";
  if (term === "fast") return "constraints_tech";
  if (term === "high-quality") return "definition_of_done";
  return "design_direction";
}

function hasAssertedContext(text: string, start: number, end: number): boolean {
  const before = text.slice(0, start).split(localBoundary).at(-1) ?? "";
  const after = text.slice(end).split(localBoundary)[0];
  return !uncertainPrefix.test(before) && !uncertainSuffix.test(after);
}

function explicitCalendarDate(text: string): boolean {
  if (monthName.test(text)) return true;
  if (/\b\d{4}-\d{2}-\d{2}\b/u.test(text)) return true;
  const numeric = /\b(\d{1,2})[/-](\d{1,2})(?:[/-]\d{2,4})?\b/u.exec(text);
  if (!numeric) return false;
  const [, first, second] = numeric;
  return (
    Number(first) > 12 ||
    Number(second) > 12 ||
    Number(first) === Number(second)
  );
}

export function inspectSpanRules(
  span: Span,
  isIllustrativeDate: ReturnType<typeof dateIllustrations>,
): SpanRules {
  const { text } = span;
  const concrete: PatternMatch[] = [];
  const vague = findVagueTerms(text).map((match) => ({
    ...match,
    slot: vagueSlot(match.term, text),
  }));
  // A size-split clause may have lost negation or conditions from its context.
  if (span.fragment || injection.test(text)) return { concrete, vague };

  function addPattern(
    slot: Slot,
    start: number,
    end: number,
    date?: PatternMatch["date"],
  ) {
    if (hasAssertedContext(text, start, end))
      concrete.push({ slot, start, end, ...(date ? { date } : {}) });
  }

  for (const [slot, expressions] of patternEntries) {
    for (const expression of expressions) {
      for (const match of text.matchAll(expression)) {
        addPattern(slot, match.index, match.index + match[0].length);
      }
    }
  }

  const pageList = /(?:^|\s)pages\s*:\s*(.+)$/iu.exec(text);
  if (pageList) {
    const list = pageList[1];
    const listStart = pageList.index + pageList[0].length - list.length;
    for (const name of list.matchAll(
      /(?:^\s*|,\s*(?:and\s+)?|\s+and\s+)([\p{L}][\p{L}\p{N} /-]*?)(?=\s*,|\s+and\s+|\s*$)/giu,
    )) {
      if (uncertainPrefix.test(name[1]) || uncertainSuffix.test(name[1]))
        continue;
      const start = listStart + name.index + name[0].length - name[1].length;
      addPattern("pages_screens", start, start + name[1].length);
    }
  }

  if (deadlineContext.test(text)) {
    for (const date of strictDates.parse(text, dateReference)) {
      const start = span.normalizedStart + date.index;
      const month = date.start.get("month");
      const day = date.start.get("day");
      if (
        !date.end &&
        month !== null &&
        day !== null &&
        date.start.isCertain("month") &&
        date.start.isCertain("day") &&
        explicitCalendarDate(date.text) &&
        !isIllustrativeDate(start, start + date.text.length)
      ) {
        addPattern("deadline", date.index, date.index + date.text.length, {
          month,
          day,
          year: date.start.isCertain("year") ? date.start.get("year") : null,
        });
      }
    }
  }

  // A generic website plus vague qualifiers leaves the scope unresolved.
  if (
    vague.length &&
    concrete.length === 1 &&
    concrete[0].slot === "deliverables" &&
    /^websites?$/iu.test(text.slice(concrete[0].start, concrete[0].end))
  )
    return { concrete: [], vague };
  return { concrete, vague };
}

export function evaluateRules(
  rules: SpanRules,
  { slot, start, end }: PatternMatch,
): Item["verdicts"]["rules"] {
  if (rules.vague.some((hit) => start < hit.end && hit.start < end))
    return "vague";
  return rules.concrete.some(
    (hit) => hit.slot === slot && start <= hit.start && hit.end <= end,
  )
    ? "concrete"
    : "no-pattern";
}
