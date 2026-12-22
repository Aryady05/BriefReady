import { z } from "zod/v3";
import {
  checkSchema,
  checkerVerdictSchema,
  extractionSchema,
  spanIdSchema,
  type Extraction,
} from "./schemas";

export const MODEL_TIMEOUT_MS = 10_000;

export const modelSpanSchema = z
  .object({ id: spanIdSchema, text: z.string().min(1) })
  .strict();
export const batchRequestSchema = z
  .object({ spans: z.array(modelSpanSchema).min(1) })
  .strict();
const checkerModeSchema = z.enum(["required", "off"]);
const batchItemSchema = extractionSchema.extend({
  supported: checkerVerdictSchema,
});
export const batchResponseSchema = z
  .object({ items: z.array(batchItemSchema), checkerMode: checkerModeSchema })
  .strict();
const modelEnvelope = z.object({ items: z.array(z.unknown()) }).strict();

export type ModelSpan = z.infer<typeof modelSpanSchema>;
export type BatchItem = z.infer<typeof batchItemSchema>;
export type BatchResponse = z.infer<typeof batchResponseSchema>;
export type CheckerMode = z.infer<typeof checkerModeSchema>;

export function extractionKey({
  spanId,
  slot,
  valueStart,
  valueEnd,
}: Pick<Extraction, "spanId" | "slot" | "valueStart" | "valueEnd">): string {
  return `${spanId}:${slot}:${valueStart}:${valueEnd}`;
}

export function wrapClientData(data: unknown): string {
  const json = JSON.stringify(data)
    .replaceAll("<", "\\u003c")
    .replaceAll(">", "\\u003e");
  return `<CLIENT_DATA>\n${json}\n</CLIENT_DATA>`;
}

export function validateExtractions(
  output: unknown,
  spans: readonly ModelSpan[],
) {
  const envelope = modelEnvelope.parse(output);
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

export function validateChecks(output: unknown, itemIds: readonly string[]) {
  const envelope = modelEnvelope.parse(output);
  const allowedIds = new Set(itemIds);
  const checks = new Map<string, BatchItem["supported"]>();

  for (const row of envelope.items) {
    const result = checkSchema.safeParse(row);
    if (!result.success || !allowedIds.has(result.data.itemId)) continue;
    const { itemId, supported } = result.data;
    const previous = checks.get(itemId);
    checks.set(
      itemId,
      previous === undefined || previous === supported
        ? supported
        : "unavailable",
    );
  }
  return checks;
}
