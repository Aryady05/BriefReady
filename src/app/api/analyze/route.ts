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

export const maxDuration = 30;
const headers = { "Cache-Control": "no-store" };

export async function POST(request: Request): Promise<Response> {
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
  try {
    const extracted = await extractRequirements(spans, request.signal);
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
    return Response.json(result, { headers });
  } catch {
    return Response.json(
      { error: "Gemini extraction is unavailable for this batch." },
      { status: 503, headers },
    );
  }
}
