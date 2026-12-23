import "server-only";
import { LlmError } from "./llm-errors";

export function responseError(
  status: number,
  headers: Headers,
  body: unknown,
): LlmError {
  const record =
    body && typeof body === "object" && "error" in body ? body.error : null;
  const error =
    record && typeof record === "object"
      ? (record as Record<string, unknown>)
      : {};
  const description = JSON.stringify(error);
  const schemaFailure =
    status === 400 &&
    /json_validate_failed|structured output|failed to generate (?:valid )?json/iu.test(
      `${typeof error.code === "string" ? error.code : ""} ${typeof error.message === "string" ? error.message : ""}`,
    );
  const quota =
    status === 402 ||
    (status === 429 &&
      /daily|per.day|credits?|insufficient|exhausted|spending|budget|insufficient_quota|hard.limit|billing/iu.test(
        description,
      ));
  const retryHeader = headers.get("Retry-After");
  const seconds = retryHeader === null ? NaN : Number(retryHeader);
  const retryAfterMs =
    retryHeader === null
      ? 0
      : Number.isFinite(seconds)
        ? Math.max(0, seconds * 1000)
        : Math.max(0, Date.parse(retryHeader) - Date.now()) || 0;
  const retryable =
    !quota &&
    headers.get("X-Should-Retry") !== "false" &&
    [429, 502, 503, 504].includes(status);
  return new LlmError(
    quota ? "quota" : schemaFailure ? "schema" : "http",
    quota ? "AI limit reached." : "Groq request failed.",
    status,
    retryAfterMs,
    retryable,
  );
}

export async function backoff(
  retry: number,
  retryAfterMs: number,
  signal: AbortSignal,
) {
  signal.throwIfAborted();
  const base = retry === 1 ? 500 : 1500;
  const delay = Math.max(base * (0.8 + Math.random() * 0.4), retryAfterMs);
  await new Promise<void>((resolve, reject) => {
    const abort = () => {
      clearTimeout(timer);
      reject(new LlmError("timeout", "Analysis deadline exceeded."));
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", abort);
      resolve();
    }, delay);
    signal.addEventListener("abort", abort, { once: true });
  });
}
