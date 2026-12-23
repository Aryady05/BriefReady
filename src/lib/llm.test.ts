// @vitest-environment node
import { afterEach, expect, it, vi } from "vitest";
import { z } from "zod/v3";
import { callStructuredModel } from "./llm";

const { generateContent } = vi.hoisted(() => ({ generateContent: vi.fn() }));
vi.mock("@google/genai", () => ({
  FunctionCallingConfigMode: { ANY: "ANY" },
  ThinkingLevel: { LOW: "LOW" },
  GoogleGenAI: class {
    models = { generateContent };
  },
}));

afterEach(() => {
  vi.unstubAllEnvs();
  generateContent.mockReset();
});

it("aborts a stalled model call at the ten-second deadline", async () => {
  vi.stubEnv("GEMINI_API_KEY", "fake-key-for-timeout-test");
  vi.stubEnv("LLM_MODEL", "fake-model-for-timeout-test");
  let signal: AbortSignal | undefined;
  generateContent.mockImplementation(
    ({ config }: { config: { abortSignal: AbortSignal } }) => {
      signal = config.abortSignal;
      const { promise, reject } = Promise.withResolvers();
      config.abortSignal.addEventListener(
        "abort",
        () => reject(config.abortSignal.reason),
        { once: true },
      );
      return promise;
    },
  );
  await expect(
    callStructuredModel({
      name: "timeout_test",
      instructions: "Fake timeout verification",
      input: "Build a modern website quickly",
      schema: z.object({ items: z.array(z.string()) }),
    }),
  ).rejects.toMatchObject({ name: "TimeoutError" });
  expect(signal?.aborted).toBe(true);
  expect(generateContent).toHaveBeenCalledTimes(1);
}, 15_000);
