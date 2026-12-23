import "server-only";
import { LlmError } from "./llm-errors";

interface Reservation {
  at: number;
  tokens: number;
}

export function createTokenBudget() {
  const models = new Map<
    string,
    {
      requests: Reservation[];
      day: number;
      dayCalls: number;
      dayTokens: number;
    }
  >();
  return (model: string, estimatedTokens: number, now = Date.now()) => {
    const positive = (name: string, fallback: number) => {
      const value = process.env[name]?.trim();
      const result = value ? Number(value) : fallback;
      if (!Number.isSafeInteger(result) || result < 1)
        throw new Error(`${name} must be a positive integer.`);
      return result;
    };
    const minuteTokens = positive("LLM_TOKENS_PER_MINUTE", 7000);
    const dailyTokens = positive("LLM_TOKENS_PER_DAY", 180000);
    const minuteCalls = positive("LLM_REQUESTS_PER_MINUTE", 8);
    const dailyCalls = positive("LLM_REQUESTS_PER_DAY", 90);
    const day = Math.floor(now / 86_400_000);
    let bucket = models.get(model);
    if (!bucket) {
      bucket = { requests: [], day, dayCalls: 0, dayTokens: 0 };
      models.set(model, bucket);
    }
    bucket.requests = bucket.requests.filter(
      (entry) => entry.at > now - 60_000,
    );
    if (bucket.day !== day) {
      bucket.day = day;
      bucket.dayCalls = 0;
      bucket.dayTokens = 0;
    }
    const reserved = bucket.requests.reduce(
      (sum, entry) => sum + entry.tokens,
      0,
    );
    if (
      estimatedTokens > minuteTokens ||
      bucket.dayCalls >= dailyCalls ||
      bucket.dayTokens + estimatedTokens > dailyTokens
    ) {
      throw new LlmError("quota", "AI limit reached.", 429);
    }
    if (
      bucket.requests.length >= minuteCalls ||
      reserved + estimatedTokens > minuteTokens
    ) {
      let remaining = reserved;
      for (const [index, entry] of bucket.requests.entries()) {
        remaining -= entry.tokens;
        if (
          bucket.requests.length - index - 1 < minuteCalls &&
          remaining + estimatedTokens <= minuteTokens
        )
          throw new LlmError(
            "quota",
            "AI limit reached.",
            429,
            entry.at + 60_000 - now,
          );
      }
    }
    const reservation = { at: now, tokens: estimatedTokens };
    bucket.requests.push(reservation);
    bucket.dayCalls++;
    bucket.dayTokens += estimatedTokens;
    let settled = false;
    return (actualTokens: number | undefined) => {
      if (settled || actualTokens === undefined) return;
      settled = true;
      // Unknown or failed usage stays reserved; never refund an unmeasured call.
      if (Number.isSafeInteger(actualTokens) && actualTokens >= 0) {
        if (bucket.day === day)
          bucket.dayTokens += actualTokens - reservation.tokens;
        reservation.tokens = actualTokens;
      }
    };
  };
}

export const reserveTokens = createTokenBudget();
