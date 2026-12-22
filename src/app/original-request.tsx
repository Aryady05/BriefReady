import { Fragment } from "react";
import type { Item } from "@/lib/analysis/schemas";
import { SLOT_LABELS } from "@/lib/analysis/slots";

interface OriginalRequestProps {
  raw: string;
  items: readonly Item[];
  activeIds: readonly string[];
  onQuote: (item: Item) => void;
}

export function OriginalRequest({
  raw,
  items,
  activeIds,
  onQuote,
}: OriginalRequestProps) {
  const cited = items.flatMap((item) => {
    const { start, end, quote } = item;
    if (
      start === null ||
      end === null ||
      quote === null ||
      raw.slice(start, end) !== quote
    )
      return [];
    return [{ item, start, end, active: activeIds.includes(item.id) }];
  });
  const marked: typeof cited = [];
  for (const quote of cited.sort(
    (a, b) => Number(b.active) - Number(a.active) || a.start - b.start,
  )) {
    if (
      !marked.some(
        (other) => quote.start < other.end && other.start < quote.end,
      )
    )
      marked.push(quote);
  }
  marked.sort((a, b) => a.start - b.start);

  let offset = 0;
  const passages = marked.map(({ item, start, end, active }) => {
    const before = raw.slice(offset, start);
    offset = end;
    return (
      <Fragment key={item.id}>
        {before}
        <button
          id={`source-${item.id}`}
          type="button"
          className={`source-quote source-${item.label}${active ? " source-active" : ""}`}
          onClick={() => onQuote(item)}
          aria-label={`${raw.slice(start, end)}. Go to ${SLOT_LABELS[item.slot].toLowerCase()} in the brief`}
        >
          {raw.slice(start, end)}
        </button>
      </Fragment>
    );
  });

  return (
    <div className="source-text">
      {passages}
      {raw.slice(offset)}
    </div>
  );
}
