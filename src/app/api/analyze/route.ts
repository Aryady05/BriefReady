import { checkRequirements } from "@/lib/analysis/checker";
import { readCheckerMode } from "@/lib/analysis/checker-config";
import { extractRequirements } from "@/lib/analysis/extractor";
import {
  batchRequestSchema,
  extractionKey,
  type BatchResponse,
  type ModelSpan,
} from "@/lib/analysis/protocol";
import { containsContactDetails } from "@/lib/analysis/redact";
import {
  currentAnalysis,
  withinAnalysis,
  type CallStats,
} from "@/lib/llm-context";
import { LlmError } from "@/lib/llm-errors";
import { AI_LIMIT_NOTICE } from "@/lib/llm-notice";
import { throttleIp } from "@/lib/llm-throttle";

export const maxDuration = 30;
const headers = { "Cache-Control": "no-store" };
const callHeaders = (stats?: CallStats) => ({
  ...headers,
  "X-Analysis-Calls": String(stats?.requests ?? 0),
  "X-Analysis-Models": stats?.answeredModels.join(",") ?? "",
  "X-Analysis-Fallback": String(stats?.fallbackUsed ?? false),
});

export async function POST(request: Request): Promise<Response> {
  const ip =
    request.headers.get("x-forwarded-for")?.split(",")[0].trim() ||
    request.headers.get("x-real-ip");
  if (ip) {
    const limit = throttleIp(ip);
    if (!limit.allowed)
      return Response.json(
        {
          error: limit.daily
            ? "Daily request limit reached. Please try again tomorrow."
            : "Too many requests. Please wait a minute and try again.",
        },
        {
          status: 429,
          headers: { ...headers, "Retry-After": String(limit.retryAfter) },
        },
      );
  }
  const payload: unknown = await request.json().catch(() => null);
  const parsed = batchRequestSchema.safeParse(payload);
  if (!parsed.success)
    return Response.json(
      { error: "Provide a valid batch of request spans." },
      { status: 400, headers },
    );

  const [first, ...rest] = parsed.data.spans;
  const spans: [ModelSpan, ...ModelSpan[]] = [first, ...rest];
  const ids = new Set(spans.map((span) => span.id));
  if (
    ids.size !== spans.length ||
    containsContactDetails(spans.map((span) => span.text).join("\n"))
  ) {
    return Response.json(
      {
        error:
          "Request spans must have unique IDs and redacted contact details.",
      },
      { status: 400, headers },
    );
  }

  const checkerMode = readCheckerMode();
  let callStats: CallStats | undefined;
  try {
    const { value: result, stats } = await withinAnalysis(
      request.signal,
      async () => {
        callStats = currentAnalysis()?.stats;
        try {
          const extracted = await extractRequirements(spans, request.signal);
          // The checker depends on extracted items, so these two calls are sequential.
          const checks =
            checkerMode === "required" && extracted.length
              ? await checkRequirements(spans, extracted, request.signal).catch(
                  () => null,
                )
              : null;
          const result: BatchResponse = {
            checkerMode,
            items: extracted.map((item) => ({
              ...item,
              supported:
                checkerMode === "off"
                  ? "not-run"
                  : (checks?.get(extractionKey(item)) ?? "unavailable"),
            })),
          };
          return result;
        } finally {
          const stats = currentAnalysis()?.stats;
          console.info(
            JSON.stringify({
              event: "analysis_calls",
              spans: spans.length,
              calls: stats?.requests ?? 0,
              models: stats?.answeredModels ?? [],
              fallback: stats?.fallbackUsed ?? false,
            }),
          );
        }
      },
    );
    if (stats.quotaReached)
      return Response.json(
        { error: AI_LIMIT_NOTICE },
        { status: 402, headers: callHeaders(stats) },
      );
    return Response.json(result, {
      headers: callHeaders(stats),
    });
  } catch (error) {
    return Response.json(
      {
        error:
          error instanceof LlmError && error.kind === "quota"
            ? AI_LIMIT_NOTICE
            : "AI extraction is unavailable for this batch.",
      },
      {
        status:
          error instanceof LlmError && error.kind === "quota"
            ? (error.status ?? 402)
            : 503,
        headers: {
          ...callHeaders(callStats),
          ...(error instanceof LlmError &&
          error.kind === "quota" &&
          error.status === 429 &&
          error.retryAfterMs > 0 &&
          !callStats?.requests
            ? { "Retry-After": String(Math.ceil(error.retryAfterMs / 1000)) }
            : {}),
        },
      },
    );
  }
}
