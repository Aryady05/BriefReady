import {
  assembleReview,
  groundExtractions,
  inspectRequest,
  patternFallback,
  type GroundingInput,
} from "./consensus";
import {
  batchResponseSchema,
  extractionKey,
  MODEL_TIMEOUT_MS,
  type BatchItem,
  type BatchResponse,
  type CheckerMode,
  type ModelSpan,
} from "./protocol";
import {
  originalValueOffsets,
  redactSpans,
  type RedactedSpan,
  type Redaction,
} from "./redact";
import { AI_LIMIT_NOTICE } from "../llm-notice";

const LONG_REQUEST_WORDS = 600;
const SPANS_PER_BATCH = 15;

export interface BatchStatus {
  firstSpan: string;
  lastSpan: string;
  status: "pending" | "analysed" | "not analysed";
  failedStage?: "extractor" | "checker";
}

export interface AnalysisDetails {
  batches: readonly BatchStatus[];
  redactions: readonly Redaction[];
  shortRequest: boolean;
  checkerMode: CheckerMode;
  limitReached?: boolean;
  limitMessage?: string;
}

class AnalysisLimitError extends Error {}

type RequestBatch = (
  spans: readonly ModelSpan[],
  signal: AbortSignal,
) => Promise<BatchResponse>;

async function requestBatch(spans: readonly ModelSpan[], signal: AbortSignal) {
  const result = await fetch("/api/analyze", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ spans }),
    cache: "no-store",
    signal: AbortSignal.any([
      signal,
      AbortSignal.timeout(2 * MODEL_TIMEOUT_MS + 5_000),
    ]),
  });
  if (!result.ok) {
    if (result.status === 402 || result.status === 429) {
      const body: unknown = await result.json().catch(() => null);
      const message =
        body && typeof body === "object" && "error" in body ? body.error : null;
      if (
        typeof message === "string" &&
        [
          AI_LIMIT_NOTICE,
          "Daily request limit reached. Please try again tomorrow.",
          "Too many requests. Please wait a minute and try again.",
        ].includes(message)
      ) {
        throw new AnalysisLimitError(message);
      }
    }
    throw new Error("The extraction batch failed.");
  }
  const data: unknown = await result.json();
  return batchResponseSchema.parse(data);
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
  items: readonly BatchItem[],
): (GroundingInput & { supported: BatchItem["supported"] })[] {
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
        const { items, checkerMode } = await sendBatch(spans, signal);
        const checkFailed =
          checkerMode === "required" &&
          items.some(
            ({ supported }) =>
              supported === "unavailable" || supported === "not-run",
          );
        batches[index] = checkFailed
          ? {
              ...batches[index],
              status: "not analysed",
              failedStage: "checker",
            }
          : { ...batches[index], status: "analysed" };
        return { items: restoreOffsets(group, items), checkerMode };
      } catch (error) {
        batches[index] = {
          ...batches[index],
          status: "not analysed",
          failedStage: "extractor",
        };
        throw error;
      } finally {
        if (!signal.aborted) onProgress([...batches]);
      }
    }),
  );
  signal.throwIfAborted();

  const modes = outcomes.flatMap((outcome) =>
    outcome.status === "fulfilled" ? [outcome.value.checkerMode] : [],
  );
  const checkerMode: CheckerMode =
    modes.length && modes.every((mode) => mode === "off") ? "off" : "required";
  const extractions = outcomes.flatMap((outcome, index) => {
    if (outcome.status === "fulfilled") return outcome.value.items;
    const failedIds = new Set(groups[index].map(({ id }) => id));
    return patternFallback(
      inspection,
      inspection.spans.filter(({ id }) => failedIds.has(id)),
    ).map((item) => ({ ...item, supported: "unavailable" as const }));
  });

  const candidates = groundExtractions(inspection, extractions);
  const byKey = new Map(
    extractions.map((item) => [extractionKey(item), item.supported]),
  );
  const checkerVerdicts = new Map(
    candidates.map(
      (item) =>
        [item.id, byKey.get(extractionKey(item)) ?? "unavailable"] as const,
    ),
  );
  const limitFailure = outcomes.find(
    (outcome) =>
      outcome.status === "rejected" &&
      outcome.reason instanceof AnalysisLimitError,
  );
  const details: AnalysisDetails = {
    batches,
    redactions,
    shortRequest: wordCount <= 4,
    checkerMode,
    ...(limitFailure?.status === "rejected"
      ? {
          limitReached: true,
          limitMessage: limitFailure.reason.message as string,
        }
      : {}),
  };
  return {
    ...assembleReview(inspection, candidates, checkerVerdicts, checkerMode),
    details,
  };
}
