import { z } from "zod/v3";
import { SLOTS } from "./slots";

export const slotSchema = z.enum(SLOTS);
export const spanIdSchema = z.string().regex(/^S[1-9]\d*$/u);

const startOffset = z.number().int().nonnegative();
const endOffset = z.number().int().min(1);
const extractorLabel = z.enum(["confirmed", "unclear"]);
const checkerSupport = z.enum(["yes", "no", "partial"]);
export const checkerVerdictSchema = z.enum([
  ...checkerSupport.options,
  "unavailable",
  "not-run",
]);

// Keep provider schemas flat. Validate ranges against the actual span separately.
export const extractionSchema = z
  .object({
    spanId: spanIdSchema,
    slot: slotSchema,
    label: extractorLabel,
    valueStart: startOffset,
    valueEnd: endOffset,
    reason: z.enum([
      "explicit requirement",
      "ambiguous wording",
      "conditional statement",
    ]),
  })
  .strict();

export const checkSchema = z
  .object({ itemId: z.string().min(1), supported: checkerSupport })
  .strict();

export const itemSchema = z
  .object({
    id: z.string().min(1),
    slot: slotSchema,
    label: z.enum(["confirmed", "unclear", "missing"]),
    spanId: spanIdSchema.nullable(),
    start: startOffset.nullable(),
    end: endOffset.nullable(),
    quote: z.string().min(1).nullable(),
    value: z.string().min(1).nullable(),
    reason: z.string().min(1),
    verdicts: z
      .object({
        extractor: z.enum([
          ...extractorLabel.options,
          "unavailable",
          "not-run",
        ]),
        checker: checkerVerdictSchema,
        rules: z.enum(["concrete", "vague", "no-pattern", "not-run"]),
      })
      .strict(),
  })
  .strict()
  .refine(
    ({ label, spanId, start, end, quote, value }) => {
      if (label === "missing") {
        return (
          spanId === null &&
          start === null &&
          end === null &&
          quote === null &&
          value === null
        );
      }

      return (
        spanId !== null &&
        start !== null &&
        end !== null &&
        start < end &&
        quote !== null &&
        quote.length === end - start &&
        (label !== "confirmed" || value !== null)
      );
    },
    { message: "Item provenance must match its label and raw offsets" },
  );

export const fieldSchema = z
  .object({
    text: z.string(),
    origin: z.enum(["confirmed", "tbc", "user-edited"]),
    itemIds: z.array(z.string().min(1)),
  })
  .strict();

export type Extraction = z.infer<typeof extractionSchema>;
export type Check = z.infer<typeof checkSchema>;
export type Item = z.infer<typeof itemSchema>;
export type BriefField = z.infer<typeof fieldSchema>;
