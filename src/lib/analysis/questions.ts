import type { Item } from "./schemas";
import { SLOTS, type Slot } from "./slots";

export interface ClientQuestion {
  id: string;
  slot: Slot;
  text: string;
  qualifier?: string;
}

export interface VagueFlag {
  term: string;
  item: Item;
}

const templates: Record<Slot, string> = {
  deliverables: "What should we deliver for this project?",
  pages_screens: "Which pages or screens should we include?",
  features: "Which features do you need at launch?",
  deadline: "Is there a firm deadline or a launch event we should plan around?",
  content_owner: "Who will provide the copy, images, and other content?",
  design_direction:
    "What visual direction should we follow? Could you share examples?",
  definition_of_done:
    "What should be in place for you to sign off on the project?",
  constraints_tech:
    "Are there any platforms or technical constraints we should plan for?",
  responsibilities: "Who should handle feedback, approvals, and launch?",
};

const weights: Record<Slot, number> = {
  deliverables: 0,
  pages_screens: 1,
  features: 2,
  deadline: 3,
  content_owner: 5,
  design_direction: 6,
  definition_of_done: 7,
  constraints_tech: 8,
  responsibilities: 9,
};

const budgetWording =
  /\b(?:budget|cost|price|payments?|subscriptions?|licen[cs]es?|paid)\b|[$£€₹]/iu;

function vagueQuestion(slot: Slot, wording: string): string {
  switch (slot) {
    case "deadline":
      return `When you say ‘${wording}’, what delivery date are you aiming for?`;
    case "design_direction":
      return `What does ‘${wording}’ mean to you? Could you share examples you like?`;
    case "constraints_tech":
      return `When you say ‘${wording}’, what measurable target should we agree on?`;
    case "definition_of_done":
      return `How should we verify that the result meets your ‘${wording}’ expectation?`;
    default:
      return `Could you clarify what you mean by ‘${wording}’?`;
  }
}

export function generateQuestions(
  items: readonly Item[],
  flags: readonly VagueFlag[],
): ClientQuestion[] {
  const questions: (ClientQuestion & { weight: number })[] = [];

  for (const slot of SLOTS) {
    const unresolved = items.filter(
      (item) => item.slot === slot && item.label !== "confirmed",
    );
    if (!unresolved.length) continue;
    const budgetAffecting =
      weights[slot] > 4 &&
      unresolved.some((item) => budgetWording.test(item.quote ?? ""));
    questions.push({
      id: slot,
      slot,
      text: templates[slot],
      weight: budgetAffecting ? 4 : weights[slot],
    });
  }

  const seen = new Set<string>();
  for (const { term, item } of flags) {
    const id = `vague-${item.slot}-${term.replaceAll(" ", "-")}`;
    if (seen.has(id) || item.quote === null) continue;
    seen.add(id);
    questions.push({
      id,
      slot: item.slot,
      text: vagueQuestion(item.slot, item.quote),
      qualifier: item.quote,
      weight: weights[item.slot],
    });
  }

  return questions
    .sort((left, right) => left.weight - right.weight)
    .map(({ id, slot, text, qualifier }) =>
      qualifier === undefined
        ? { id, slot, text }
        : { id, slot, text, qualifier },
    );
}
