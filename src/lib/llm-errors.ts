export class LlmError extends Error {
  constructor(
    public readonly kind: "quota" | "http" | "timeout" | "schema" | "network",
    message: string,
    public readonly status?: number,
    public readonly retryAfterMs = 0,
    public readonly retryable = false,
  ) {
    super(message);
    this.name = "LlmError";
  }
}
