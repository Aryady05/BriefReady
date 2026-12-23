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
  wrapClientData,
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

const SPANS_PER_BATCH = 8;
const MAX_BATCH_BYTES = 1450;
const MAX_SPAN_BYTES = 1200;
const MAX_BATCH_PATTERNS = 8;

export interface BatchStatus {
  firstSpan: string;
  lastSpan: string;
  status: "pending" | "waiting for quota" | "analysed" | "not analysed";
  failedStage?: "extractor" | "checker";
}

export interface AnalysisDetails {
  batches: readonly BatchStatus[];
  redactions: readonly Redaction[];
  shortRequest: boolean;
  checkerMode: CheckerMode;
  incompleteExtraction?: true;
  limitReached?: boolean;
  limitMessage?: string;
}

class AnalysisLimitError extends Error {}
class InvalidAnalysisResponse extends Error {}

type RequestBatch = (
  spans: readonly ModelSpan[],
  signal: AbortSignal,
  onWait?: () => void,
) => Promise<BatchResponse>;

const quotaMessages = [
  AI_LIMIT_NOTICE,
  "Daily request limit reached. Please try again tomorrow.",
  "Too many requests. Please wait a minute and try again.",
];

function waitForQuota(ms: number, signal: AbortSignal) {
  signal.throwIfAborted();
  return new Promise<void>((resolve, reject) => {
    const cancel = () => {
      clearTimeout(timer);
      reject(signal.reason);
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", cancel);
      resolve();
    }, ms);
    signal.addEventListener("abort", cancel, { once: true });
  });
}

async function requestBatch(
  spans: readonly ModelSpan[],
  signal: AbortSignal,
  onWait?: () => void,
  allowRetry = true,
): Promise<BatchResponse> {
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
      if (typeof message === "string" && quotaMessages.includes(message)) {
        const retrySeconds = Number(result.headers.get("Retry-After"));
        if (
          allowRetry &&
          result.status === 429 &&
          retrySeconds > 0 &&
          retrySeconds <= 60
        ) {
          onWait?.();
          await waitForQuota(retrySeconds * 1000, signal);
          return requestBatch(spans, signal, onWait, false);
        }
        throw new AnalysisLimitError(message);
      }
    }
    throw new Error("The extraction batch failed.");
  }
  try {
    return batchResponseSchema.parse(await result.json());
  } catch {
    signal.throwIfAborted();
    throw new InvalidAnalysisResponse();
  }
}

function groupSpans(
  spans: readonly RedactedSpan[],
  rules: ReturnType<typeof inspectRequest>["rules"],
): RedactedSpan[][] {
  const encoder = new TextEncoder();
  const groups: RedactedSpan[][] = [];
  let batch: RedactedSpan[] = [];
  let patterns = 0;
  for (const span of spans) {
    const nextPatterns = rules.get(span.id)?.concrete.length ?? 0;
    const next = [...batch, span].map(({ id, text }) => ({ id, text }));
    if (
      batch.length &&
      (batch.length === SPANS_PER_BATCH ||
        patterns + nextPatterns > MAX_BATCH_PATTERNS ||
        encoder.encode(wrapClientData(next)).length > MAX_BATCH_BYTES)
    ) {
      groups.push(batch);
      batch = [];
      patterns = 0;
    }
    batch.push(span);
    patterns += nextPatterns;
  }
  if (batch.length) groups.push(batch);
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
  const inspection = inspectRequest(raw, MAX_SPAN_BYTES);
  const { redactedSpans, redactions } = redactSpans(
    inspection.request,
    inspection.spans,
  );
  const wordCount = raw.trim().split(/\s+/u).filter(Boolean).length;
  const groups = groupSpans(redactedSpans, inspection.rules);
  const batches: BatchStatus[] = groups.map((group) => ({
    firstSpan: group[0].id,
    lastSpan: group[group.length - 1].id,
    status: "pending",
  }));
  onProgress([...batches]);

  async function runBatch(group: RedactedSpan[], index: number) {
    const spans = group.map(({ id, text }) => ({ id, text }));
    try {
      const { items, checkerMode } = await sendBatch(spans, signal, () => {
        batches[index] = { ...batches[index], status: "waiting for quota" };
        onProgress([...batches]);
      });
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
      return {
        items: restoreOffsets(group, items),
        checkerMode,
        returnedCount: items.length,
      };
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
  }
  type BatchResult = Awaited<ReturnType<typeof runBatch>>;
  const outcomes: PromiseSettledResult<BatchResult>[] = [];
  for (const [index, group] of groups.entries()) {
    signal.throwIfAborted();
    try {
      outcomes.push({
        status: "fulfilled",
        value: await runBatch(group, index),
      });
    } catch (reason) {
      outcomes.push({ status: "rejected", reason });
    }
  }
  signal.throwIfAborted();
  if (
    outcomes.length &&
    outcomes.every(
      (outcome) =>
        outcome.status === "rejected" &&
        outcome.reason instanceof InvalidAnalysisResponse,
    )
  )
    throw new InvalidAnalysisResponse();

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

  const grounded = groundExtractions(inspection, extractions);
  const completedIds = new Set(
    outcomes.flatMap((outcome, index) =>
      outcome.status === "fulfilled" ? groups[index].map(({ id }) => id) : [],
    ),
  );
  // A successful response can omit evidence. Reuse local patterns for review
  // only, after excluding any evidence that overlaps a redaction.
  const recovered = groundExtractions(
    inspection,
    patternFallback(
      inspection,
      inspection.spans.filter(({ id }) => completedIds.has(id)),
    ),
  ).filter(
    (item) =>
      !redactions.some(
        ({ start, end }) => item.start < end && start < item.end,
      ) &&
      !grounded.some(
        (candidate) =>
          candidate.slot === item.slot &&
          candidate.spanId === item.spanId &&
          candidate.start <= item.start &&
          item.end <= candidate.end,
      ),
  );
  const recoveredCandidates = recovered.map((item) => ({
    ...item,
    id: `local-${item.id}`,
  }));
  const recoveredItemIds = new Set(recoveredCandidates.map(({ id }) => id));
  const candidates = [...grounded, ...recoveredCandidates];
  const returnedCount = outcomes.reduce(
    (count, outcome) =>
      count +
      (outcome.status === "fulfilled" ? outcome.value.returnedCount : 0),
    0,
  );
  const offsetDrops = outcomes.reduce(
    (count, outcome) =>
      count +
      (outcome.status === "fulfilled"
        ? outcome.value.returnedCount - outcome.value.items.length
        : 0),
    0,
  );
  const incompleteExtraction = recovered.length > 0 || offsetDrops > 0;
  if (incompleteExtraction)
    console.info(
      JSON.stringify({
        event: "analysis_coverage",
        returned: returnedCount,
        invalidOrRedactedOffsets: offsetDrops,
        recoveredPatterns: recovered.length,
      }),
    );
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
    ...(incompleteExtraction ? { incompleteExtraction: true } : {}),
    ...(limitFailure?.status === "rejected"
      ? {
          limitReached: true,
          limitMessage: limitFailure.reason.message as string,
        }
      : {}),
  };
  const review = assembleReview(
    inspection,
    candidates,
    checkerVerdicts,
    checkerMode,
  );
  return {
    ...review,
    items: review.items.map((item) =>
      recoveredItemIds.has(item.id) && item.reason === "checker unavailable"
        ? {
            ...item,
            reason:
              "The AI did not return this evidence. A local pattern found it for review.",
          }
        : item,
    ),
    details,
  };
}
