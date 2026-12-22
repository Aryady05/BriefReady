import { SLOT_LABELS } from "../analysis/slots";
import {
  selectBrief,
  selectChecklist,
  selectQuestions,
  TO_BE_CONFIRMED,
  type ReviewState,
} from "./store";

export const EDITED_PROVENANCE = "Added by you, not from the client request";
export const CHECKLIST_PROVENANCE = "Entered by you (not from client)";

export type CopySection = "brief" | "checklist" | "questions" | "all";
export type CopyFormat = "text" | "markdown";

export function formatCopy(
  state: ReviewState,
  section: CopySection,
  format: CopyFormat,
): string {
  const markdown = format === "markdown";
  const heading = (title: string) => (markdown ? `## ${title}` : title);
  const escape = (text: string) =>
    markdown ? text.replace(/[\\`*_{}\[\]<>&#+!|~.()-]/gu, "\\$&") : text;
  const indent = (text: string, spaces: number) =>
    text.replace(/\r?\n/gu, `\n${" ".repeat(spaces)}`);
  const withHeading = (title: string, body: string[]) =>
    `${heading(title)}\n\n${body.join("\n")}`;

  function brief() {
    return withHeading(
      "Draft brief",
      selectBrief(state).map(({ slot, field }) => {
        const label = SLOT_LABELS[slot];
        const value = indent(
          escape(field.text.trim() ? field.text : TO_BE_CONFIRMED),
          2,
        );
        const provenance =
          field.origin === "user-edited" ? ` (${EDITED_PROVENANCE})` : "";
        return markdown
          ? `- **${label}** — ${value}${provenance}`
          : `${label}: ${value}${provenance}`;
      }),
    );
  }

  function checklist() {
    const entries = selectChecklist(state).filter(({ field }) =>
      field.text.trim(),
    );
    if (!entries.length)
      return withHeading("Deliverables checklist", [TO_BE_CONFIRMED]);

    return withHeading(
      "Deliverables checklist",
      entries.map(({ slot, field }) => {
        const provenance =
          field.origin === "user-edited"
            ? ` — ${escape(CHECKLIST_PROVENANCE)}`
            : "";
        const value = indent(escape(field.text), 6);
        return `${markdown ? "- [ ]" : "☐"} ${SLOT_LABELS[slot]}: ${value}${provenance}`;
      }),
    );
  }

  function questions() {
    const entries = selectQuestions(state).open.filter(({ text }) =>
      text.trim(),
    );
    return entries.length > 0
      ? withHeading(
          "Questions for the client",
          entries.map(
            ({ text }, index) => `${index + 1}. ${indent(escape(text), 3)}`,
          ),
        )
      : "";
  }

  switch (section) {
    case "brief":
      return brief();
    case "checklist":
      return checklist();
    case "questions":
      return questions();
    case "all":
      return [brief(), checklist(), questions()].filter(Boolean).join("\n\n");
  }
}
