import "server-only";
import { z, type ZodTypeAny } from "zod/v3";
import { zodToJsonSchema } from "zod-to-json-schema";
import { ATTEMPT_TIMEOUT_MS, readLlmConfiguration } from "./llm-config";
import { currentAnalysis, withinAnalysis } from "./llm-context";
import { LlmError } from "./llm-errors";
import { backoff, responseError } from "./llm-retry";
import { reserveTokens } from "./llm-budget";

export function checkLlmConfiguration(): void {
  readLlmConfiguration();
}

interface StructuredCall {
  name: string;
  instructions: string;
  input: string;
  schema: ZodTypeAny;
  maxCompletionTokens?: number;
  signal?: AbortSignal;
}

const responseSchema = z.object({
  model: z.string().min(1),
  usage: z.object({ total_tokens: z.number().int().nonnegative() }).optional(),
  choices: z
    .array(
      z.object({
        finish_reason: z.string().nullable().optional(),
        message: z.object({ content: z.string().nullable() }),
      }),
    )
    .min(1),
});

export async function callStructuredModel(
  call: StructuredCall,
): Promise<unknown> {
  if (!currentAnalysis()) {
    return (
      await withinAnalysis(call.signal ?? new AbortController().signal, () =>
        callStructuredModel(call),
      )
    ).value;
  }
  const context = currentAnalysis()!;
  const { apiKey, extractorModel, checkerModel } = readLlmConfiguration();
  const checker = call.name === "submit_checks";
  const primary = checker ? checkerModel : extractorModel;
  const fallback = checker ? extractorModel : checkerModel;
  const schema = zodToJsonSchema(call.schema, { $refStrategy: "none" });
  delete schema.$schema;
  const maxCompletionTokens =
    call.maxCompletionTokens ?? (checker ? 1536 : 2048);
  // A UTF-8 byte count is a conservative estimate, not an exact tokenizer.
  // Include the schema and framing; reserve output before starting any fetch.
  const estimatedTokens =
    Buffer.byteLength(
      call.instructions + call.input + JSON.stringify(schema),
      "utf8",
    ) +
    maxCompletionTokens +
    128;
  const signal = call.signal
    ? AbortSignal.any([call.signal, context.signal])
    : context.signal;

  for (let attempt = 1; attempt <= 3; attempt++) {
    signal.throwIfAborted();
    const model = attempt === 1 ? primary : fallback;
    const started = performance.now();
    const controller = new AbortController();
    const attemptSignal = AbortSignal.any([signal, controller.signal]);
    const timer = setTimeout(() => controller.abort(), ATTEMPT_TIMEOUT_MS);
    let status = 0;
    let failure: LlmError | undefined;
    let usedTokens: number | undefined;
    let finishReason: "stop" | "length" | "other" | undefined;
    try {
      const settle = reserveTokens(model, estimatedTokens);
      context.stats.requests++;
      const work = async () => {
        const response = await fetch(
          "https://api.groq.com/openai/v1/chat/completions",
          {
            method: "POST",
            headers: {
              Authorization: `Bearer ${apiKey}`,
              "Content-Type": "application/json",
            },
            signal: attemptSignal,
            body: JSON.stringify({
              model,
              messages: [
                { role: "system", content: call.instructions },
                { role: "user", content: call.input },
              ],
              stream: false,
              temperature: 0.1,
              reasoning_effort: "low",
              include_reasoning: false,
              max_completion_tokens: maxCompletionTokens,
              response_format: {
                type: "json_schema",
                json_schema: { name: call.name, strict: true, schema },
              },
            }),
          },
        );
        status = response.status;
        const text = await response.text();
        attemptSignal.throwIfAborted();
        let body: unknown;
        try {
          body = JSON.parse(text);
        } catch {
          if (!response.ok) throw responseError(status, response.headers, null);
          throw new LlmError("schema", "Groq returned malformed JSON.");
        }
        if (!response.ok) throw responseError(status, response.headers, body);
        if (
          body &&
          typeof body === "object" &&
          "error" in body &&
          body.error &&
          typeof body.error === "object" &&
          "code" in body.error &&
          typeof body.error.code === "number"
        ) {
          status = body.error.code;
          throw responseError(status, response.headers, body);
        }
        try {
          const envelope = responseSchema.parse(body);
          usedTokens = envelope.usage?.total_tokens;
          settle(usedTokens);
          if (envelope.model !== model)
            throw new Error("Unexpected response model");
          const choice = envelope.choices[0];
          finishReason =
            choice.finish_reason === "length" || choice.finish_reason === "stop"
              ? choice.finish_reason
              : "other";
          if (finishReason === "length" || choice.message.content === null)
            throw new Error("Incomplete response");
          const result = call.schema.parse(JSON.parse(choice.message.content));
          context.stats.answeredModels.push(model);
          context.stats.fallbackUsed ||= attempt > 1;
          return result;
        } catch {
          throw new LlmError(
            "schema",
            "Groq response failed schema validation.",
          );
        }
      };
      const cancelled = new Promise<never>((_, reject) => {
        attemptSignal.addEventListener(
          "abort",
          () =>
            reject(
              new LlmError(
                "timeout",
                "Model request timed out.",
                undefined,
                0,
                !signal.aborted,
              ),
            ),
          { once: true },
        );
      });
      return await Promise.race([work(), cancelled]);
    } catch (error) {
      failure =
        error instanceof LlmError
          ? error
          : attemptSignal.aborted
            ? new LlmError(
                "timeout",
                "Model request timed out.",
                undefined,
                0,
                !signal.aborted,
              )
            : new LlmError("network", "Groq could not be reached.");
      if (
        failure.kind === "quota" &&
        !(status === 0 && failure.retryAfterMs > 0)
      )
        context.stats.quotaReached = true;
    } finally {
      clearTimeout(timer);
      console.info(
        JSON.stringify({
          event: "llm_attempt",
          role: checker ? "checker" : "extractor",
          attempt,
          status,
          latencyMs: Math.round(performance.now() - started),
          model,
          fallback: attempt > 1,
          tokens: usedTokens ?? null,
          reservedTokens: estimatedTokens,
          finishReason,
          failure: failure?.kind,
        }),
      );
    }
    if (!failure?.retryable || attempt === 3 || signal.aborted) throw failure;
    await backoff(attempt, failure.retryAfterMs, signal);
  }
  throw new LlmError("http", "Groq request failed.");
}
