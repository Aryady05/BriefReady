import {
  assembleReview,
  groundExtractions,
  inspectRequest,
  patternFallback,
  type GroundingInput,
} from "./consensus";
import {
  extractionResponseSchema,
  MODEL_TIMEOUT_MS,
  type ModelSpan,
} from "./protocol";
import {
  originalValueOffsets,
  redactSpans,
  type RedactedSpan,
  type Redaction,
} from "./redact";
import type { Extraction } from "./schemas";

const LONG_REQUEST_WORDS = 600;
const SPANS_PER_BATCH = 15;

export interface BatchStatus {
  firstSpan: string;
  lastSpan: string;
  status: "pending" | "analysed" | "not analysed";
}

export interface AnalysisDetails {
  batches: readonly BatchStatus[];
  redactions: readonly Redaction[];
  shortRequest: boolean;
}

type RequestBatch = (
  spans: readonly ModelSpan[],
  signal: AbortSignal,
) => Promise<Extraction[]>;

async function requestBatch(spans: readonly ModelSpan[], signal: AbortSignal) {
  const result = await fetch("/api/analyze", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ spans }),
    cache: "no-store",
    signal: AbortSignal.any([
      signal,
      AbortSignal.timeout(MODEL_TIMEOUT_MS + 5_000),
    ]),
  });
  if (!result.ok) throw new Error("The extraction batch failed.");
  const data: unknown = await result.json();
  return extractionResponseSchema.parse(data).items;
}

function groupSpans(
  spans: readonly RedactedSpan[],
  wordCount: number,
): RedactedSpan[][] {
  if (!spans.length) return [];
  if (wordCount <= LONG_REQUEST_WORDS) return [[...spans]];

  const groups: RedactedSpan[][] = [];
  for (let start = 0; start < spans.length; start += SPANS_PER_BATCH) {
    groups.push(spans.slice(start, start + SPANS_PER_BATCH));
  }
  return groups;
}

function restoreOffsets(
  batch: readonly RedactedSpan[],
  items: readonly Extraction[],
): GroundingInput[] {
  const byId = new Map(batch.map((span) => [span.id, span]));
  return items.flatMap((item) => {
    const span = byId.get(item.spanId);
    if (!span) return [];
    const offsets = originalValueOffsets(span, item.valueStart, item.valueEnd);
    return offsets ? [{ ...item, ...offsets }] : [];
  });
}

interface AnalyzeOptions {
  signal: AbortSignal;
  onProgress: (batches: readonly BatchStatus[]) => void;
  sendBatch?: RequestBatch;
}

export async function analyzeRequest(
  raw: string,
  { signal, onProgress, sendBatch = requestBatch }: AnalyzeOptions,
) {
  const inspection = inspectRequest(raw);
  const { redactedSpans, redactions } = redactSpans(
    inspection.request,
    inspection.spans,
  );
  const wordCount = raw.trim().split(/\s+/u).filter(Boolean).length;
  const groups = groupSpans(redactedSpans, wordCount);
  const batches: BatchStatus[] = groups.map((group) => ({
    firstSpan: group[0].id,
    lastSpan: group[group.length - 1].id,
    status: "pending",
  }));
  onProgress([...batches]);

  const outcomes = await Promise.allSettled(
    groups.map(async (group, index) => {
      const spans = group.map(({ id, text }) => ({ id, text }));
      try {
        const items = await sendBatch(spans, signal);
        batches[index] = { ...batches[index], status: "analysed" };
        return restoreOffsets(group, items);
      } catch (error) {
        batches[index] = { ...batches[index], status: "not analysed" };
        throw error;
      } finally {
        if (!signal.aborted) onProgress([...batches]);
      }
    }),
  );
  signal.throwIfAborted();

  const extractions = outcomes.flatMap((outcome, index) => {
    if (outcome.status === "fulfilled") return outcome.value;
    const failedIds = new Set(groups[index].map(({ id }) => id));
    return patternFallback(
      inspection,
      inspection.spans.filter(({ id }) => failedIds.has(id)),
    );
  });

  const candidates = groundExtractions(inspection, extractions);
  const details: AnalysisDetails = {
    batches,
    redactions,
    shortRequest: wordCount <= 4,
  };
  return { ...assembleReview(inspection, candidates, new Map()), details };
}
