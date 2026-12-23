// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod/v3";
import { callStructuredModel, checkLlmConfiguration } from "./llm";
import { withinAnalysis } from "./llm-context";
import { createIpThrottle } from "./llm-throttle";
import { createTokenBudget } from "./llm-budget";
import { POST } from "../app/api/analyze/route";

const primary = "test/extractor";
const secondary = "test/checker";
const schema = z.object({ items: z.array(z.string()) }).strict();
const call = {
  name: "submit_extractions",
  instructions: "Fake test instructions",
  input: "Fake client data",
  schema,
};
let fetchMock: ReturnType<typeof vi.fn>;

function success(model = primary, content: unknown = { items: ["valid"] }) {
  return Response.json({
    model,
    choices: [{ message: { content: JSON.stringify(content) } }],
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(Math, "random").mockReturnValue(0.5);
  vi.spyOn(console, "info").mockImplementation(() => {});
  vi.stubEnv("GROQ_API_KEY", "fake-adapter-key");
  for (const name of [
    "LLM_TOKENS_PER_MINUTE",
    "LLM_TOKENS_PER_DAY",
    "LLM_REQUESTS_PER_MINUTE",
    "LLM_REQUESTS_PER_DAY",
  ])
    vi.stubEnv(name, "1000000");
  vi.stubEnv("LLM_MODEL", primary);
  vi.stubEnv("LLM_MODEL_CHECKER", secondary);
  vi.stubEnv("LLM_FALLBACK_MODELS", `${secondary},${primary}`);
  vi.stubEnv("ANALYZE_RATE_LIMIT_MINUTE", "");
  vi.stubEnv("ANALYZE_RATE_LIMIT_DAY", "");
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Groq adapter", () => {
  it("sends strict schemas and privacy settings, validates JSON, and logs safe metadata", async () => {
    fetchMock.mockResolvedValueOnce(success());
    expect(await callStructuredModel(call)).toEqual({ items: ["valid"] });
    const [url, options] = fetchMock.mock.calls[0];
    expect(url).toBe("https://api.groq.com/openai/v1/chat/completions");
    const body = JSON.parse(options.body);
    expect(body).toMatchObject({
      model: primary,
      temperature: 0.1,
      stream: false,
      reasoning_effort: "low",
      include_reasoning: false,
      max_completion_tokens: 2048,
      response_format: {
        type: "json_schema",
        json_schema: { name: call.name, strict: true },
      },
    });
    expect(body).not.toHaveProperty("provider");
    expect(body).not.toHaveProperty("plugins");
    expect(body.messages).toEqual([
      { role: "system", content: call.instructions },
      { role: "user", content: call.input },
    ]);
    const logs = vi
      .mocked(console.info)
      .mock.calls.map(([entry]) => JSON.parse(entry));
    expect(logs[0]).toMatchObject({
      attempt: 1,
      status: 200,
      model: primary,
      fallback: false,
    });
    expect(JSON.stringify(logs)).not.toContain("fake-adapter-key");
    expect(JSON.stringify(logs)).not.toContain(call.input);
  });

  it("retries 503 once on the other model and records the fallback", async () => {
    fetchMock
      .mockResolvedValueOnce(Response.json({}, { status: 503 }))
      .mockResolvedValueOnce(success(secondary));
    const promise = withinAnalysis(new AbortController().signal, () =>
      callStructuredModel(call),
    );
    await vi.advanceTimersByTimeAsync(500);
    const { value, stats } = await promise;
    expect(value).toEqual({ items: ["valid"] });
    expect(stats).toMatchObject({
      requests: 2,
      answeredModels: [secondary],
      fallbackUsed: true,
    });
    expect(
      fetchMock.mock.calls.map(([, options]) => JSON.parse(options.body).model),
    ).toEqual([primary, secondary]);
  });

  it("starts the checker on its configured model and falls back to the extractor model", async () => {
    fetchMock
      .mockResolvedValueOnce(Response.json({}, { status: 502 }))
      .mockResolvedValueOnce(success(primary));
    const promise = callStructuredModel({ ...call, name: "submit_checks" });
    await vi.advanceTimersByTimeAsync(500);
    await expect(promise).resolves.toEqual({ items: ["valid"] });
    expect(
      fetchMock.mock.calls.map(([, options]) => JSON.parse(options.body).model),
    ).toEqual([secondary, primary]);
  });

  it("honors Retry-After on burst 429", async () => {
    fetchMock
      .mockResolvedValueOnce(
        Response.json(
          { error: { message: "Rate limit exceeded" } },
          { status: 429, headers: { "Retry-After": "2" } },
        ),
      )
      .mockResolvedValueOnce(success(secondary));
    const promise = callStructuredModel(call);
    await vi.advanceTimersByTimeAsync(1999);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    await expect(promise).resolves.toEqual({ items: ["valid"] });
  });

  it("stops repeated 503 responses after at most two retries", async () => {
    fetchMock.mockImplementation(async () =>
      Response.json({}, { status: 503 }),
    );
    const result = expect(callStructuredModel(call)).rejects.toMatchObject({
      status: 503,
    });
    await vi.advanceTimersByTimeAsync(2000);
    await result;
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("retries a ten-second timeout and then succeeds", async () => {
    fetchMock
      .mockImplementationOnce(() => new Promise(() => {}))
      .mockResolvedValueOnce(success(secondary));
    const promise = callStructuredModel(call);
    await vi.advanceTimersByTimeAsync(9999);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(501);
    await expect(promise).resolves.toEqual({ items: ["valid"] });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[0][1].signal.aborted).toBe(true);
  });

  it("never exceeds the shared 25-second deadline on stalled requests", async () => {
    fetchMock.mockImplementation(() => new Promise(() => {}));
    const started = Date.now();
    const result = expect(callStructuredModel(call)).rejects.toMatchObject({
      kind: "timeout",
    });
    await vi.advanceTimersByTimeAsync(25_000);
    await result;
    expect(Date.now() - started).toBe(25_000);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("shares the overall deadline between extractor and dependent checker", async () => {
    fetchMock.mockImplementation(() => new Promise(() => {}));
    const result = expect(
      withinAnalysis(new AbortController().signal, async () => {
        await new Promise((resolve) => setTimeout(resolve, 20_000));
        return callStructuredModel({ ...call, name: "submit_checks" });
      }),
    ).rejects.toMatchObject({ kind: "timeout" });
    await vi.advanceTimersByTimeAsync(25_000);
    await result;
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("does not send an early retry when Retry-After exceeds the overall deadline", async () => {
    fetchMock.mockResolvedValue(
      Response.json({}, { status: 429, headers: { "Retry-After": "60" } }),
    );
    const result = expect(callStructuredModel(call)).rejects.toMatchObject({
      kind: "timeout",
    });
    await vi.advanceTimersByTimeAsync(25_000);
    await result;
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it.each([400, 401, 402, 403])("does not retry HTTP %i", async (status) => {
    fetchMock.mockResolvedValueOnce(Response.json({}, { status }));
    await expect(callStructuredModel(call)).rejects.toMatchObject({ status });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it.each([
    "Daily quota exhausted",
    "Insufficient credits",
    "Daily budget reached",
  ])("does not retry quota 429: %s", async (message) => {
    fetchMock.mockResolvedValueOnce(
      Response.json({ error: { message } }, { status: 429 }),
    );
    await expect(callStructuredModel(call)).rejects.toMatchObject({
      kind: "quota",
      status: 429,
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it.each([
    "malformed envelope",
    "malformed content",
    "schema mismatch",
    "unexpected model",
  ])("rejects %s without retrying", async (kind) => {
    const response =
      kind === "malformed envelope"
        ? new Response("{")
        : kind === "malformed content"
          ? Response.json({
              model: primary,
              choices: [{ message: { content: "{" } }],
            })
          : kind === "unexpected model"
            ? success("unexpected/model")
            : success(primary, { items: [42] });
    fetchMock.mockResolvedValueOnce(response);
    await expect(callStructuredModel(call)).rejects.toMatchObject({
      kind: "schema",
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it.each([
    "GROQ_API_KEY",
    "LLM_MODEL",
    "LLM_MODEL_CHECKER",
    "LLM_FALLBACK_MODELS",
  ])("fails startup if %s is missing", (name) => {
    vi.stubEnv(name, "");
    expect(checkLlmConfiguration).toThrow(
      `Missing required server environment variable ${name}.`,
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("IP throttling and quota handling", () => {
  it("reserves tokens before concurrent calls and reconciles measured usage", () => {
    vi.stubEnv("LLM_TOKENS_PER_MINUTE", "7000");
    const reserve = createTokenBudget();
    const settle = reserve(primary, 5000, 0);
    expect(() => reserve(primary, 3000, 0)).toThrow("AI limit reached.");
    settle(1000);
    expect(() => reserve(primary, 3000, 0)).not.toThrow();
    expect(() => reserve(secondary, 5000, 0)).not.toThrow();
    expect(() => reserve(primary, 5000, 60_000)).not.toThrow();
  });

  it("retains unknown usage reservations and refuses an oversized request", () => {
    vi.stubEnv("LLM_TOKENS_PER_MINUTE", "7000");
    const reserve = createTokenBudget();
    const settle = reserve(primary, 5000, 0);
    settle(undefined);
    expect(() => reserve(primary, 3000, 0)).toThrow("AI limit reached.");
    expect(() => reserve(secondary, 7001, 0)).toThrow("AI limit reached.");
  });

  it("enforces daily token and request budgets with UTC reset", () => {
    vi.stubEnv("LLM_TOKENS_PER_DAY", "5000");
    vi.stubEnv("LLM_REQUESTS_PER_DAY", "2");
    const reserve = createTokenBudget();
    reserve(primary, 3000, 0);
    expect(() => reserve(primary, 3000, 60_000)).toThrow("AI limit reached.");
    reserve(secondary, 100, 0);
    reserve(secondary, 100, 60_000);
    expect(() => reserve(secondary, 100, 120_000)).toThrow("AI limit reached.");
    expect(() => reserve(primary, 3000, 86_400_000)).not.toThrow();
  });

  it("does not fetch when the local token budget cannot fit the request", async () => {
    vi.stubEnv("LLM_TOKENS_PER_MINUTE", "1");
    await expect(callStructuredModel(call)).rejects.toMatchObject({
      kind: "quota",
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("records total tokens and caps checker output separately", async () => {
    fetchMock.mockResolvedValueOnce(
      Response.json({
        model: secondary,
        usage: { total_tokens: 650 },
        choices: [
          { message: { content: JSON.stringify({ items: ["valid"] }) } },
        ],
      }),
    );
    await callStructuredModel({ ...call, name: "submit_checks" });
    expect(
      JSON.parse(fetchMock.mock.calls[0][1].body).max_completion_tokens,
    ).toBe(1536);
    expect(
      JSON.parse(vi.mocked(console.info).mock.calls[0][0] as string).tokens,
    ).toBe(650);
  });

  it("returns a friendly 429 on the sixth request in a minute", async () => {
    fetchMock.mockImplementation(async () => success(primary, { items: [] }));
    for (let request = 0; request < 6; request++) {
      const response = await POST(
        new Request("http://localhost/api/analyze", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-forwarded-for": "198.51.100.19",
          },
          body: JSON.stringify({ spans: [{ id: "S1", text: "Fake request" }] }),
        }),
      );
      expect(response.status).toBe(request === 5 ? 429 : 200);
      if (request === 5) {
        expect(await response.json()).toEqual({
          error: "Too many requests. Please wait a minute and try again.",
        });
        expect(Number(response.headers.get("Retry-After"))).toBeGreaterThan(0);
      }
    }
    expect(fetchMock).toHaveBeenCalledTimes(5);
  });

  it("enforces a daily limit independently of the minute limit", () => {
    vi.stubEnv("ANALYZE_RATE_LIMIT_MINUTE", "100");
    const limit = createIpThrottle();
    for (let request = 0; request < 30; request++)
      expect(limit("198.51.100.20", 0).allowed).toBe(true);
    expect(limit("198.51.100.20", 0)).toMatchObject({
      allowed: false,
      daily: true,
    });
    expect(limit("198.51.100.20", 86_400_000).allowed).toBe(true);
  });

  it("maps exhausted credits to the existing error shape and a safe message", async () => {
    fetchMock.mockResolvedValueOnce(Response.json({}, { status: 402 }));
    const response = await POST(
      new Request("http://localhost/api/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ spans: [{ id: "S1", text: "Fake request" }] }),
      }),
    );
    expect(response.status).toBe(402);
    expect(await response.json()).toEqual({
      error: "AI limit reached. Showing pattern-rules result.",
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
