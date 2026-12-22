export interface NormalizedRequest {
  raw: string;
  text: string;
  /** Normalized UTF-16 boundaries mapped to raw UTF-16 boundaries. */
  offsetMap: readonly number[];
}

const replacements = /[ \u00a0\u202f]+|\r\n?|\n|[\u2018-\u201f]/gu;
const nonBreakingSpace = /[\u00a0\u202f]/u;
const newline = /^[\r\n]/u;
const lowercase = /^\p{Ll}/u;
const blankLine = /^[\t \u00a0\u202f]*$/u;

export function normalizeRequest(raw: string): NormalizedRequest {
  const pieces: string[] = [];
  const offsetMap = [0];
  let cursor = 0;

  function appendUnchanged(end: number) {
    pieces.push(raw.slice(cursor, end));
    for (let index = cursor + 1; index <= end; index++) {
      offsetMap.push(index);
    }
    cursor = end;
  }

  for (const match of raw.matchAll(replacements)) {
    const [token] = match;
    const start = match.index;
    const end = start + token.length;
    appendUnchanged(start);

    if (token.startsWith(" ") && !nonBreakingSpace.test(token)) {
      appendUnchanged(end);
      continue;
    }

    if (newline.test(token)) {
      const lineStart =
        start === 0
          ? 0
          : 1 +
            Math.max(
              raw.lastIndexOf("\r", start - 1),
              raw.lastIndexOf("\n", start - 1),
            );
      const hardWrap =
        !blankLine.test(raw.slice(lineStart, start)) &&
        lowercase.test(raw.slice(end));
      pieces.push(hardWrap ? " " : "\n");
    } else if (nonBreakingSpace.test(token)) {
      pieces.push(" ");
    } else {
      pieces.push(token.charCodeAt(0) <= 0x201b ? "'" : '"');
    }

    offsetMap.push(end);
    cursor = end;
  }

  appendUnchanged(raw.length);
  return { raw, text: pieces.join(""), offsetMap };
}
