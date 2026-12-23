import "server-only";
import { AsyncLocalStorage } from "node:async_hooks";
import { ANALYSIS_TIMEOUT_MS } from "./llm-config";
import { LlmError } from "./llm-errors";

export interface CallStats {
  requests: number;
  answeredModels: string[];
  fallbackUsed: boolean;
  quotaReached: boolean;
}

interface AnalysisContext {
  signal: AbortSignal;
  stats: CallStats;
}
const contexts = new AsyncLocalStorage<AnalysisContext>();
export const currentAnalysis = () => contexts.getStore();

export async function withinAnalysis<T>(
  signal: AbortSignal,
  operation: () => Promise<T>,
) {
  const controller = new AbortController();
  const combined = AbortSignal.any([signal, controller.signal]);
  const stats: CallStats = {
    requests: 0,
    answeredModels: [],
    fallbackUsed: false,
    quotaReached: false,
  };
  const timer = setTimeout(() => controller.abort(), ANALYSIS_TIMEOUT_MS);
  try {
    return await contexts.run({ signal: combined, stats }, async () => {
      combined.throwIfAborted();
      const aborted = new Promise<never>((_, reject) => {
        combined.addEventListener(
          "abort",
          () => reject(new LlmError("timeout", "Analysis deadline exceeded.")),
          { once: true },
        );
      });
      const value = await Promise.race([operation(), aborted]);
      return { value, stats };
    });
  } finally {
    clearTimeout(timer);
  }
}
