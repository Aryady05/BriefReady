# BriefReady

BriefReady turns one informal client request into an editable project brief, deliverables checklist, and prioritized questions. Review the original wording beside each decision, then copy the outputs as plain text or Markdown.

[Open BriefReady on Vercel](https://briefready-gamma-three.vercel.app)

## Run locally

Use Node.js 24.15 or newer and npm.

1. Run `npm ci`.
2. For a new checkout, copy `.env.example` to `.env.local`. Set `GEMINI_API_KEY` and `LLM_MODEL`. This project uses `gemini-3.8-flash`. An existing root `.env` also works.
3. Run `npm run dev` and open [localhost:3000](http://localhost:3000).
4. Optionally set `ANALYZE_CHECKER=off` to skip the second model call. The checker defaults to `on` when the variable is unset or blank.

The server startup check requires the key and model variables. Keep both local environment files out of Git. On Windows, use `npm.cmd` and `npx.cmd` if PowerShell blocks the script shims.

## Architecture

1. The browser normalizes smart quotes, nonbreaking spaces, and hard wraps. It segments the request into numbered clauses and keeps a map to the original UTF-16 offsets. Displayed quotes come from slices of the original text.
2. The browser masks detected email addresses and phone numbers in the model spans. The original wording and the list of redactions remain in the browser session. A request over 600 words runs in groups of 15 spans with per-batch status.
3. `POST /api/analyze` accepts the redacted spans. Gemini returns structured extraction items through a forced function call at temperature 0. A different prompt checks each value against its span and slot. Each call has a 10-second deadline. Zod validates model output and the browser rejects invalid or redacted value ranges.
4. The browser confirms a value only when the extractor, the enabled checker, and the local rules agree. With the checker off, extractor agreement and a concrete local pattern are required. Conflicting values in a slot are downgraded together. The browser computes Missing labels and ranks the follow-up questions from templates.
5. One reducer keeps the brief, checklist, and questions in sync. User edits retain provenance and survive re-analysis. The app has no accounts, database, request history, or saved drafts.

## Verification

| Check | Command | Result |
| --- | --- | --- |
| Lint | `npm run lint` | Passed |
| TypeScript | `npm run typecheck` | Passed |
| Unit and route tests | `npm test` | 180 passed |
| Adversarial requests | `npm test -- src/lib/analysis/adversarial.test.ts` | 30 of 30 passed (100%) |
| Production build | `npm run build` | Passed |
| Chromium verification | `npm run test:e2e` | 25 passed in development and production |

Coverage is 89.54% statements, 81.78% branches, 88.05% functions, and 91% lines. The adapter is included in coverage, including a real ten-second abort test with a fake SDK transport. Axe reported zero violations for empty, results, malformed-response fallback, and limited-mode states in both themes.

Run the opt-in live extraction check in PowerShell with `$env:LIVE_LLM = '1'; npm run test:live`. It sends only the built-in fake request. The observed live test failed with Google HTTP 503. This failure is separate from the deterministic test results.

Install the smoke test browser with `npx playwright install --with-deps chromium`. The adversarial tests and browser smoke use deterministic provider fixtures. They exercise prompt-injection handling, conflicts, offsets, redaction, timeouts, and review behavior without calling Google. The Chromium test also checks keyboard tabs, quote focus, clipboard output, text and control contrast in both themes, and layout at 320px.

The production browser check loaded the public site and verified the example’s exact vague wording and Missing deadline. The live Analyze request returned HTTP 503 and displayed limited mode. A successful extraction and checker run against the configured Google model remains unverified.

## Deploy

Import the GitHub repository into Vercel as a Next.js project. Configure `GEMINI_API_KEY` as a sensitive production variable, set `LLM_MODEL` to `gemini-3.8-flash`, and optionally set `ANALYZE_CHECKER`. Deploy the `main` branch.

## Known limitations

- The extractor and checker use the same Gemini model. Their judgments can agree and still misread a quote. The local rules are an additional gate, and the verdict panel exposes all three signals for review.
- The local rules favor concrete English patterns. Relative dates, ambiguous numeric dates, unusual phrasing, and requirements split across clauses can stay Unclear. Different confirmed values in a slot are treated as conflicting even when a client may intend both.
- Redaction covers recognizable email addresses and phone numbers. Other personal information can reach Google in redacted request text. Provider handling is described in [Google’s Gemini API terms](https://ai.google.dev/gemini-api/terms).

## Roadmap

Expand the rule patterns and adversarial fixtures with representative project requests. Recheck cases where the model and rules disagree, and extend keyboard and screen-reader testing across browsers.

See [DISCLOSURES.md](DISCLOSURES.md) for dependency licenses, Google’s role, and AI-assisted work.
