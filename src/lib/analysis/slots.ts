export const SLOTS = [
  "deliverables",
  "pages_screens",
  "features",
  "content_owner",
  "design_direction",
  "deadline",
  "definition_of_done",
  "constraints_tech",
  "responsibilities",
] as const;

export type Slot = (typeof SLOTS)[number];

export const SLOT_LABELS: Record<Slot, string> = {
  deliverables: "Deliverables",
  pages_screens: "Pages and screens",
  features: "Features",
  content_owner: "Content owner",
  design_direction: "Design direction",
  deadline: "Deadline",
  definition_of_done: "Definition of done",
  constraints_tech: "Technical constraints",
  responsibilities: "Responsibilities",
};
