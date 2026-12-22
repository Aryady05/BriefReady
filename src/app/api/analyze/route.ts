import { extractRequirements } from "@/lib/analysis/extractor";
import { batchRequestSchema, type ModelSpan } from "@/lib/analysis/protocol";
import { containsContactDetails } from "@/lib/analysis/redact";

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

  try {
    const items = await extractRequirements(spans, request.signal);
    return Response.json({ items }, { headers });
  } catch {
    return Response.json(
      { error: "Gemini extraction is unavailable for this batch." },
      { status: 503, headers },
    );
  }
}
