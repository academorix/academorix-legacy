import type { LeadStage } from "@academorix/domain";

import type { TimelineKind } from "@/components/platform/records/record-timeline-model";

/*
 * The lead record's pure model: the next step a lead is waiting on, and which timeline kind each
 * activity belongs to. The stage machine itself stays on the server (`lead.moves`); this only
 * words what is usually next, so the record answers "what do I do with this lead now".
 */

/** The next step, by key (words come from the catalogue). `null` once the lead is closed. */
export type NextStep =
  | "firstContact"
  | "bookTrial"
  | "recordTrial"
  | "makeOffer"
  | "chaseOffer"
  | null;

export function nextStepFor(stage: LeadStage): NextStep {
  switch (stage) {
    case "new":
      return "firstContact";
    case "contacted":
      return "bookTrial";
    case "trial_booked":
      return "recordTrial";
    case "trial_done":
      return "makeOffer";
    case "offer":
      return "chaseOffer";
    default:
      return null;
  }
}

/** Timeline kind of an activity: calls, meetings and notes are notes; email and chat are messages. */
export function timelineKindOf(kind: string): TimelineKind {
  if (kind === "email" || kind === "whatsapp") return "messages";
  if (kind === "stage" || kind === "system") return "changes";
  return "notes";
}
