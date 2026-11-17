/*
 * The runtime half of the trials contract part: the board column of a candidate and the column
 * labels. `trials.ts` is generated (from tools/scripts/data/contract-parts/trials.json) and
 * re-exports this file, so every name is still imported from "./trials".
 */
import type { TrialCandidateView, TrialStage } from "./trials";

export const trialStage = (c: Pick<TrialCandidateView, "status" | "decision">): TrialStage =>
  c.decision ??
  (c.status === "attended" ? "attended" : c.status === "no_show" ? "decline" : "invited");

export const TRIAL_STAGE_LABEL: Readonly<Record<TrialStage, string>> = {
  invited: "Invited",
  attended: "Attended",
  offer: "Offer",
  waitlist: "Waitlist",
  decline: "Declined",
};
