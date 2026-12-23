import "server-only";

export const ATTEMPT_TIMEOUT_MS = 10_000;
export const ANALYSIS_TIMEOUT_MS = 25_000;

export function readLlmConfiguration() {
  const required = (name: string) => {
    const value = process.env[name]?.trim();
    if (!value)
      throw new Error(`Missing required server environment variable ${name}.`);
    return value;
  };
  const apiKey = required("GROQ_API_KEY");
  const extractorModel = required("LLM_MODEL");
  const checkerModel = required("LLM_MODEL_CHECKER");
  const fallbacks = required("LLM_FALLBACK_MODELS")
    .split(",")
    .map((value) => value.trim());
  const models = [extractorModel, checkerModel];
  if (
    new Set(models).size !== 2 ||
    models.some((model) => !/^[a-z\d._-]+\/[a-z\d._:-]+$/iu.test(model))
  ) {
    throw new Error(
      "LLM_MODEL and LLM_MODEL_CHECKER must be distinct model IDs.",
    );
  }
  if (
    fallbacks.length !== 2 ||
    new Set(fallbacks).size !== 2 ||
    fallbacks.some((model) => !models.includes(model))
  ) {
    throw new Error(
      "LLM_FALLBACK_MODELS must contain exactly the two configured role models.",
    );
  }
  return { apiKey, extractorModel, checkerModel };
}
