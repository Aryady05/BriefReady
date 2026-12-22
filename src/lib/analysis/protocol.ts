import { z } from "zod/v3";
import { extractionSchema, spanIdSchema } from "./schemas";

export const MODEL_TIMEOUT_MS = 10_000;

export const modelSpanSchema = z
  .object({ id: spanIdSchema, text: z.string().min(1) })
  .strict();
export const batchRequestSchema = z
  .object({ spans: z.array(modelSpanSchema).min(1) })
  .strict();
export const extractionResponseSchema = z
  .object({ items: z.array(extractionSchema) })
  .strict();
const extractionEnvelope = z.object({ items: z.array(z.unknown()) }).strict();

export type ModelSpan = z.infer<typeof modelSpanSchema>;

export function validateExtractions(
  output: unknown,
  spans: readonly ModelSpan[],
) {
  const envelope = extractionEnvelope.parse(output);
  const spanLengths = new Map(spans.map(({ id, text }) => [id, text.length]));

  return envelope.items.flatMap((row) => {
    const parsed = extractionSchema.safeParse(row);
    if (!parsed.success) return [];
    const { spanId, valueStart, valueEnd } = parsed.data;
    const length = spanLengths.get(spanId);
    return length !== undefined && valueStart < valueEnd && valueEnd <= length
      ? [parsed.data]
      : [];
  });
}
