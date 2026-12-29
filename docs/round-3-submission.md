# BriefReady Round 3 submission

- [Working project](https://briefready-gamma-three.vercel.app)
- [Source repository](https://github.com/Aryady05/BriefReady)
- [Final product PDF](../BriefReady-Round-3.pdf)
- [Deployed app revision](https://github.com/Aryady05/BriefReady/commit/767a7334dc4e83175feec268d4a373cf5b653f9a)

## Completed features

- Paste one client message and see its original wording beside the review.
- Load one of three examples covering a vague website, a Shopify store, and a mobile UI/UX project.
- Extract stated project requirements and label each item Confirmed, Unclear, or Missing.
- See verbatim evidence for Confirmed and Unclear items and navigate between evidence and brief fields.
- Flag vague language and conflicting values for review. See extractor, checker, and rule verdicts in **Why this label**.
- Edit the brief, deliverables checklist, and ranked client questions. Unresolved brief fields read **To be confirmed**.
- See provenance on user edits, undo them, and accept or reject re-analysis changes while keeping user edits.
- Copy any output or all outputs together as plain text or Markdown.
- Review redactions of detected emails and phone numbers, and see analysis progress, failed batches, or limited mode.
- Use keyboard navigation, light or dark themes, and responsive layouts. Reset the session or copy the draft before refresh clears it.

## Technical architecture and implementation

Next.js App Router, React, strict TypeScript, and Tailwind CSS run on Vercel. In the browser, the app normalises and segments the text, preserves raw offsets, and masks recognized emails and phone numbers in the model input. One server route calls Groq-hosted GPT-OSS 120B for extraction and GPT-OSS 20B for batched checking when candidates are available. It requests strict structured JSON and validates it with Zod. Timeouts, retry limits, and token reservations bound the model calls.

The browser verifies offsets and quotes against the original request. Confirmation requires extractor, enabled checker, and local rules to agree. Local code finds conflicts, missing slots, and candidate questions. A single React reducer supplies the brief, checklist, and questions and retains the provenance of edits. The original request and draft live in browser memory and clear on refresh. Groq may still receive names or other details outside the contact redaction patterns. See [disclosures](../DISCLOSURES.md) and the [README](../README.md).

## Three named improvements and changes after Round 2

1. **Why this label.** The expanded panel shows the three verdicts and the reason. It explains why explicit-looking evidence can remain Unclear when checking is unavailable.
2. **Adversarial test set.** Thirty labelled cases exercise injection, contradictions, vague terms, messy text, and length extremes. The README documents results and distinguishes synthetic fixtures from live provider checks.
3. **Provenance guard.** User-entered values are marked and kept separate from client evidence. Changed extracted values retain their source references. Undo and re-analysis preserve consistent state across the three output views.

All three were present in the pre–Round 3 Git baseline (`cf54faa`, ahead of the 24 December cutoff) and shipped in the final release. During the Round 3 window, we added a copy-before-refresh reminder and an end-to-end test proving refresh clears an edit without silently resubmitting the request. We also improved the clone-and-run documentation and verified the new deployment. The report credits the commitments as final-release capabilities and identifies these later changes separately.

## Testing details

| Verification | Result |
| --- | --- |
| Lint, TypeScript, production build | Passed |
| Vitest | 229 of 229 passed |
| Adversarial fixture set, included in Vitest | 30 of 30 passed |
| Chromium against the local production build | 29 of 29 passed |
| Chromium against the public deployment | 29 of 29 passed |
| Live Groq smoke tests against the public deployment | 2 of 2 passed with synthetic requests |
| Axe | Zero violations in empty, results, error, incomplete, and limited mode, in both themes |
| Clean public clone | npm install verification with `npm ci` and startup/refresh test passed with fixture credentials |
| Production dependency audit and provider-key scan | Zero reported vulnerabilities and zero key matches |

The browser suite uses intercepted model responses to exercise the main flow, failures, keyboard controls, copy formats, and re-analysis reproducibly. The live checks are a separate smoke test. The fixture pass rate measures the labelled scenarios. Model output can still miss requirements or misinterpret evidence.

## Roadmap and future development

1. Grow the labelled corpus using anonymised freelance requests. Measure missed valid requirements and false confirmations separately.
2. Extend the grounding rules and fixture coverage for dates, multilingual messages, and requirements split across sentences.
3. Observe new users doing intake without coaching. Improve the handoff and expand accessibility testing across browsers and assistive technologies.
