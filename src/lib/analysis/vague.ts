export const VAGUE_TERMS = [
  "as soon as possible",
  "user-friendly",
  "high-quality",
  "professional",
  "modern",
  "simple",
  "clean",
  "asap",
  "quickly",
  "nice",
  "fast",
  "soon",
  "intuitive",
  "easy",
  "polished",
] as const;

type VagueTerm = (typeof VAGUE_TERMS)[number];

const wordCharacter = "[\\p{L}\\p{N}_]";
const termPatterns = VAGUE_TERMS.map((term) => {
  const phrase = term.replace(/[- ]/gu, (separator) =>
    separator === "-" ? "[-\\u2010-\\u2014 \\t]+" : "[ \\t]+",
  );
  return {
    term,
    pattern: new RegExp(
      `(?<!${wordCharacter})${phrase}(?!${wordCharacter})`,
      "giu",
    ),
  };
});

export function findVagueTerms(text: string) {
  const hits: { term: VagueTerm; start: number; end: number }[] = [];
  for (const { term, pattern } of termPatterns) {
    for (const match of text.matchAll(pattern)) {
      hits.push({
        term,
        start: match.index,
        end: match.index + match[0].length,
      });
    }
  }
  return hits.sort((left, right) => left.start - right.start);
}
