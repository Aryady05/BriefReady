import "server-only";
import {
  FunctionCallingConfigMode,
  GoogleGenAI,
  ThinkingLevel,
} from "@google/genai";
import type { ZodTypeAny } from "zod/v3";
import { zodToJsonSchema } from "zod-to-json-schema";
import { MODEL_TIMEOUT_MS } from "./analysis/protocol";

function readConfiguration() {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  const model = process.env.LLM_MODEL?.trim();
  if (!apiKey)
    throw new Error(
      "Missing required server environment variable GEMINI_API_KEY.",
    );
  if (!model)
    throw new Error("Missing required server environment variable LLM_MODEL.");
  return { apiKey, model };
}

export function checkLlmConfiguration(): void {
  readConfiguration();
}

interface StructuredCall {
  name: string;
  instructions: string;
  input: string;
  schema: ZodTypeAny;
  signal?: AbortSignal;
}

export async function callStructuredModel({
  name,
  instructions,
  input,
  schema,
  signal,
}: StructuredCall): Promise<unknown> {
  const { apiKey, model } = readConfiguration();
  const client = new GoogleGenAI({ apiKey, vertexai: false });
  const timeout = AbortSignal.timeout(MODEL_TIMEOUT_MS);
  const abortSignal = signal ? AbortSignal.any([signal, timeout]) : timeout;
  const parametersJsonSchema = zodToJsonSchema(schema, {
    $refStrategy: "none",
  });
  delete parametersJsonSchema.$schema;

  const response = await client.models.generateContent({
    model,
    contents: input,
    config: {
      temperature: 0,
      systemInstruction: instructions,
      abortSignal,
      httpOptions: { retryOptions: { attempts: 1 } },
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      tools: [{ functionDeclarations: [{ name, parametersJsonSchema }] }],
      toolConfig: {
        functionCallingConfig: {
          mode: FunctionCallingConfigMode.ANY,
          allowedFunctionNames: [name],
        },
      },
    },
  });

  const calls = response.functionCalls;
  if (calls?.length !== 1 || calls[0].name !== name || !calls[0].args) {
    throw new Error("Gemini returned an invalid structured response.");
  }
  return calls[0].args;
}
