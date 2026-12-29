# BriefReady

BriefReady turns one informal client request into an editable project brief, deliverables checklist, and prioritized questions. Review the original wording beside each decision, then copy the outputs as plain text or Markdown.

[Open BriefReady on Vercel](https://briefready-gamma-three.vercel.app)

[Round 3 product report](BriefReady-Round-3.pdf) · [Submission details](docs/round-3-submission.md)

## Run locally

Use Node.js 24.15 or newer and npm.

1. Run `git clone https://github.com/Aryady05/BriefReady.git`, `cd BriefReady`, then `npm ci`.
2. Copy `.env.example` to `.env.local`. Set `GROQ_API_KEY` to your server-only Groq key, then configure the production model pair shown below. An existing root `.env` also works. Local overrides take precedence.
3. Run `npm run dev` and open [localhost:3000](http://localhost:3000). Select **Vague website** and click **Try example**, then **Analyze request**.
4. In **Review**, inspect the labels and quotes. Open **Brief** to make edits, then check **Checklist** and **Questions**. Choose plain text or Markdown and use **Copy all** to keep a copy. Refreshing the page clears the request, results, and edits.

```dotenv
LLM_MODEL=openai/gpt-oss-120b
LLM_MODEL_CHECKER=openai/gpt-oss-20b
LLM_FALLBACK_MODELS=openai/gpt-oss-20b,openai/gpt-oss-120b
```

The server startup check requires the key and model variables. Keep both local environment files out of Git. Optionally set `ANALYZE_CHECKER=off` to skip the checker. It defaults to `on` when unset or blank. On Windows, use `npm.cmd` and `npx.cmd` if PowerShell blocks the script shims.

To test from a clean checkout without Groq calls, run `npm run lint`, `npm run typecheck`, `npm test`, `npx playwright install chromium`, then `npm run test:e2e`. The browser suite starts its own test server with fixture credentials and intercepts analysis requests.

## Architecture

1. The browser normalizes smart quotes, nonbreaking spaces, and hard wraps. It segments the request into numbered clauses and keeps a map to the original UTF-16 offsets. Displayed quotes come from slices of the original text.
2. The browser masks detected email addresses and phone numbers in the model spans. The original wording and the list of redactions remain in the browser session. The browser processes batches in order and sizes them by encoded payload and local rule coverage. Normal batches fit within 1,450 bytes, eight spans, and eight locally recognized patterns. Oversized clauses split at word or grapheme boundaries. The rules leave fragments unresolved when the split could hide context. Batch progress shows quota waits. A temporary local 429 can retry once at the time specified by the server. Daily limits, provider credit errors, and batches that still fail remain visible.
3. `POST /api/analyze` accepts the redacted spans. Groq returns JSON constrained by a strict schema. A different prompt checks all extracted items together against their spans and slots. Each attempt has a 10-second timeout, and extraction, checking, retries, and backoff share a 25-second deadline for each API batch. Zod validates every response, and the browser rejects invalid or redacted value ranges.
4. The browser confirms a value only when the extractor, the enabled checker, and the local rules agree. With the checker off, extractor agreement and a concrete local pattern are required. Conflicting values in a slot are downgraded together. The browser computes Missing labels and ranks the follow-up questions from templates.
5. One reducer keeps the brief, checklist, and questions in sync. User edits retain provenance and survive re-analysis. The app has no accounts, database, request history, or saved drafts.

## Verification

| Check                 | Command                                            | Result                                  |
| --------------------- | -------------------------------------------------- | --------------------------------------- |
| Lint                  | `npm run lint`                                     | Passed                                  |
| TypeScript            | `npm run typecheck`                                | Passed                                  |
| Unit and route tests  | `npm test`                                         | 229 passed                              |
| Adversarial requests  | `npm test -- src/lib/analysis/adversarial.test.ts` | 30 of 30 passed (100%)                  |
| Production build      | `npm run build`                                    | Passed                                  |
| Chromium verification | `npm run test:e2e`                                 | 29 passed against the production build  |

The table records the current regression suite. Adapter tests use mocked fetch, including timeout, quota, deadline, fallback, schema, and throttle cases. The suite verifies that the built-in example has zero Confirmed items even when both models approve the generic website term. It also checks detailed bakery evidence, sequential batching, quota waits, and continued review after a failed batch. The browser suite checks that refresh clears the draft and edits without sending another analysis request and that a fresh request can be analysed afterwards.

### Provider verification

The OpenRouter migration passed 206 mocked tests but failed all five live analyses with checker HTTP 402. The user subsequently confirmed zero account balance and chose Groq. Those failures were not passing live checks.

Groq regression checks passed: lint, TypeScript, all 216 tests, and production build with no build warnings. Coverage: 90.82% statements, 80.55% branches, 90.24% functions, and 92.14% lines. All 25 Chromium tests passed in both development and production. Axe reported zero violations in empty, results, error, and limited states in both themes. Worker color-setting warnings are harmless.

All five fake-example live runs passed JSON validation, expected labels, zero Confirmed items, and every raw quote check. Latencies were 1,779, 746, 1,570, 494, and 1,468 ms. Call counts were 2, 1, 2, 1, and 2: an empty extraction skips the checker. The first complete analysis used 1,363 total tokens (821 extractor, 542 checker). The bakery example completed in 3,181 ms with two calls; pages, technology, and deadline were Confirmed, design and responsibility evidence were Unclear, and content ownership remained Missing. Those labels are observations, not manual corrections.

A production-browser flow with a real Groq response passed Review, Brief, Checklist, Questions, provenance, edit and undo, both clipboard formats, quote highlighting, the verdict panel, and reset, using two model calls.

Live adversarial verification found a contradiction defect: a model value range ended inside the second page-count phrase, so one count was Unclear before the original Confirmed-only conflict check. With explicit user approval, a narrow local conflict guard now uses the existing asserted page/screen count patterns to demote opposing evidence. Omitted opposing counts appear only as raw-cited Unclear review items. It never promotes or repairs model output. Five added regression cases cover the recorded failure, omitted and duplicate evidence, and optional/injected counts.

Replaying the saved Groq failure now produces two Unclear items with linked conflict reasons, without another model call. A fresh live contradiction analysis also passed in 1,922 ms with two model calls and exact raw quotes. All 30 adversarial scenarios were exercised using the configured pair and the intentional outage fixtures, with 22-second pacing per model batch. The initial seven inputs consumed 13 model calls; the remaining 23 scenarios consumed 38. The fresh contradiction retest added two calls. Both injection inputs produced zero Confirmed items. Every displayed quote matched its raw slice. After the local fix, review of the 14 Confirmed values found zero false confirmations (0/14 in this small, nonrepresentative sample). This incorporates replay of the recorded contradiction failure and its fresh retest; it is not a 100% extraction-accuracy claim. Several valid concrete details remained Unclear or were omitted. Fixture cases that force checker verdicts are assessed separately by unit tests; their forced labels are not a live-model oracle.

The 1,000-word scenario produced three batches: the first hit a local token-budget 429 before any model call, the middle batch had the fixture's deliberate extractor outage, and the final batch completed. Both failed batches remained visibly `not analysed`; no value became Confirmed. The separate extractor-outage fixture deliberately made zero model calls. Therefore the long input was not fully model-analyzed, and not every scenario was a successful provider response. No provider rate-limit error was observed in the captured calls. Free-tier quotas and conservative byte-based reservations can limit large inputs even when a tokenizer would estimate fewer tokens.

All 25 browser tests passed again against the production build after the conflict fix. A separate production UI regression reproduced the original model offsets and verified two Unclear items, linked conflict reasons, and `To be confirmed` in the brief without another model call. An initial diagnostic used a text selector that omitted the label icon; correcting the selector preserved the assertion. The missing-key startup test emitted `Missing required server environment variable GROQ_API_KEY.` without revealing a value. Normal production startup still returned HTTP 200.

A secret scan found zero current or previous provider key matches in tracked/untracked source and 515 generated files. No public environment variable contained a key. Production dependency audit reported zero vulnerabilities. Runtime code reads only the Groq key. Playwright starts its own server with fixture credentials and intercepts model requests.

Run the opt-in live pipeline checks in PowerShell with `$env:LIVE_LLM = '1'; npm run test:live`. The suite checks the built-in example and a synthetic concrete request through the analysis route, including one real checker call for the concrete request. Set `LIVE_BASE_URL` to use a deployed instance. The browser fixture suite checks empty, results, error, incomplete, and limited states in both themes.

Each re-analysis stages its changes for review, including when the user has made no edits. If an accepted review drops a question the user edited, the edit stays in Saved question edits. These saved edits are separate from the questions copied for the client. If the question returns in a later review, its edit returns with it.

The subsequent QA run used synthetic text with the revised batching and rules. The built-in example produced zero Confirmed items in Chromium. The detailed bakery request completed all three batches with exact quotes. The deadline, named pages, form, Instagram feed, and map appeared as Confirmed. The page count, WordPress, checkout exclusion, and content handoff stayed Unclear. The example date was never confirmed. A separate 1,000-word run completed all five batches in 123 seconds, using six Groq calls and three local quota waits. Every quote matched its raw slice. The run used the free-tier limits and did not inject provider failures.

Install the smoke test browser with `npx playwright install --with-deps chromium`. The adversarial tests and browser smoke use deterministic provider fixtures. They exercise prompt-injection handling, conflicts, offsets, redaction, timeouts, and review behavior without calling an inference provider. The Chromium test also checks keyboard tabs, quote focus, clipboard output, text and control contrast in both themes, and layout at 320px. Use `E2E_BASE_URL` to attach browser checks to an already running server with its server environment configured.

The earlier Gemini deployment was replaced with Groq after the server-only production key and approved model variables were configured. Production verification is recorded below.

### Public production verification (24 December 2026)

The initial Groq production deployment served [BriefReady](https://briefready-gamma-three.vercel.app) from runtime commit `c37aa7b393101ce93c6990eb6f921de679315f8b`. A normal unauthenticated home request returned HTTP 200. The Groq key is a server-only Production Secret; both role model variables and their fallback list are configured. The public notice names Groq and describes email/phone redaction.

One real public analysis of the exact fake example completed in 1,990 ms with two model calls, answered by the approved 120B extractor and 20B checker. JSON and raw quote validation passed, both vague terms were Unclear, required unresolved slots were Missing, and no item was Confirmed. A separate real-provider browser flow passed Review, Brief, Checklist, Questions, quote highlighting, verdict details, editing, undo, both clipboard formats, provenance, redaction notice, and reset. Its full interaction sequence took 2,706 ms. It produced zero console errors/warnings and zero failed requests. Six downloaded application scripts contained none of the current or previous provider key values.

`E2E_BASE_URL=https://briefready-gamma-three.vercel.app npm run test:e2e` completed with 25 passed and zero failed tests. These regression tests use intercepted provider fixtures; the two real analyses above are separate. Axe reported zero violations in empty, results, error, and limited states, each in light and dark themes, with no moderate violations.

The Vercel build completed with four warning lines: two warn that the existing open Node engine range can select future major versions, and two report an unsupported host npm `cache-dir` environment setting. They did not prevent installation, build, startup, or live analysis. The engine range remains as configured in the verified source; the npm warning concerns the hosting environment. Neither warning was hidden. The local production build had no warnings.

### QA release verification

The earlier [QA deployment](https://vercel.com/astro-byte1/briefready/71W865sVayzEPDU8UiUuroMtBrkM) ran commit `b0e86306ef76011bc8bc1793bd4a0126aa0008ec`. All 28 public Chromium tests passed, including re-analysis approval and retention of removed question edits. Axe found zero violations in the five tested states in both themes. Both public live pipeline checks passed. The real browser flow took 2,614 ms, including quote navigation, editing, undo, copying, and reset. It had zero console warnings or errors, zero failed requests, and zero provider key matches across the six application scripts it downloaded.

Vercel reported the same four build warning lines as the initial Groq deployment, two about the open Node engine range and two about npm's host-provided `cache-dir` option. The local production build emitted no warnings.

### Round 3 verification (29 December 2026)

The [Round 3 deployment](https://vercel.com/astro-byte1/briefready/HuC3SzKZm9VyGVxM2wqguSQ1mjbw) serves app revision `767a7334dc4e83175feec268d4a373cf5b653f9a`. All 29 browser tests passed against the local production build and the public site, including the new refresh regression. Axe found zero violations in all ten state and theme combinations. Both synthetic live analysis checks passed against the public site. A fresh public clone passed `npm ci` and the development refresh smoke test with fixture credentials. `npm audit --omit=dev` reported zero vulnerabilities and the production artifact and tracked-source scan found zero configured provider key matches.

## Groq behavior

- Role models and the fallback list come exclusively from `LLM_MODEL`, `LLM_MODEL_CHECKER`, and `LLM_FALLBACK_MODELS`. The list must contain exactly the two distinct role models. Each role falls back only to the other model.
- One successful batch uses one extractor request and one batched checker request when extracted items exist and checking is enabled. The checker depends on extraction, so these requests are sequential. Long input uses the same payload and span limits described in Architecture. Logs and response headers report HTTP calls, answered models, and fallback use per batch.
- Retry only transient burst 429, 502, 503, 504, and timeouts, with at most two retries. Backoff is approximately 500ms and 1500ms with jitter. `Retry-After` is respected within the overall deadline. Schema failures and HTTP 400, 401, 402, 403, or recognized daily/credit quota exhaustion are not retried. Model fallback is selected explicitly on a retry, avoiding automatic router fallback on non-retryable errors.
- Requests use Groq strict `json_schema` output. OpenRouter-only provider preferences and response-healing plugins are omitted. Zod still validates every response. Enable Global ZDR in Groq Data Controls before sending client text; this is an account setting, not a request parameter.
- Temperature is 0.1 for both models to reduce sampling variation. `reasoning_effort: "low"` reduces reasoning work; `include_reasoning: false` omits it from responses but does not eliminate reasoning token usage. Output, including reasoning, is capped at 2,048 tokens for short extractor batches, 3,072 for batches over six spans or 400 characters, and 1,536 for checking. The token budget reserves the relevant cap before each call. Truncation or invalid output fails safely without automatic schema retries. See [Groq reasoning controls](https://console.groq.com/docs/reasoning).
- A successful model response can still omit requirements. When local patterns find evidence that the extractor missed, Review shows it with its raw quote and an Unclear label, and displays an incomplete analysis notice. Diagnostics log only counts and failure categories.
- Exhausted provider quota produces a typed error and the existing banner displays `AI limit reached. Showing pattern-rules result.` Checker failures retain Unclear labels. No provider text, quotes, or keys are logged. Successful calls log numeric total-token usage.
- The route limits identified IPs to five requests per minute and thirty per UTC day by default. Configure `ANALYZE_RATE_LIMIT_MINUTE` and `ANALYZE_RATE_LIMIT_DAY` to adjust those limits. Hosting must supply trustworthy forwarding headers. Requests without an identifiable IP cannot be limited by IP. This process-memory limiter is weak on serverless: separate instances and restarts have separate counters.

- Per-model rolling budgets reserve tokens before each attempt, including concurrent requests. Defaults are 7,000 tokens/minute, 180,000 tokens/UTC day, 8 requests/minute, and 90 requests/UTC day. These leave headroom below the account limits shown during setup. Configure `LLM_TOKENS_PER_MINUTE`, `LLM_TOKENS_PER_DAY`, `LLM_REQUESTS_PER_MINUTE`, and `LLM_REQUESTS_PER_DAY` to lower or adjust them.
- Reservations conservatively use the UTF-8 byte length of prompt, data, and schema plus framing and the output cap. This is not an exact tokenizer and can reject a request Groq would accept. Measured total usage replaces a reservation after a valid envelope; unmeasured failures retain the reservation. An oversized request or exhausted local budget sends no further model call and uses the existing limited-mode banner. No request text is cached or stored. Memory budgets do not cover other apps using the account or other serverless instances; provider limits remain authoritative.

## Deploy

Import the GitHub repository into Vercel as a Next.js project. Configure `GROQ_API_KEY` as a sensitive production variable and configure the three model variables listed above. Optionally configure `ANALYZE_CHECKER`, the throttle variables, and the four token/request budget variables. Enable Global ZDR in the Groq organization. OpenRouter guardrails do not carry over. Deploy the `main` branch.

## Known limitations

- The two role models can agree and still misread a quote. During fallback, both roles may use the same model. The local rules are an additional gate, and the verdict panel exposes all three signals for review. Provider outages and endpoint differences can still force limited mode.
- The local rules favor concrete English patterns. Relative dates, illustrative dates, ambiguous numeric dates, and requirements split across clauses can stay Unclear. Conflict checks compare page or screen counts within the same unit and calendar dates with matching deadline wording. Distinct features and named pages can coexist in a slot.
- Redaction covers recognizable email addresses and phone numbers. Names and other personal information can reach Groq. Global ZDR must be configured in Groq Data Controls; application redaction does not remove all personal information.

## Roadmap

Expand the rule patterns and adversarial fixtures with representative project requests. Recheck cases where the model and rules disagree, and extend keyboard and screen-reader testing across browsers.

See [DISCLOSURES.md](DISCLOSURES.md) for dependency licenses, Groq's role, and AI-assisted work.
