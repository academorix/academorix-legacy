import type { OperatorLead, OperatorLeadStage } from "@academorix/api";

/*
 * The Ops pipeline board (R1-32b, `OpsPipeline` in the console revamp map): the leads list laid out
 * as one column per stage, in funnel order. The stage is the server's (computed from the academy's
 * sign-up, plan and use), so the board reads it and never moves a card itself; owners, notes and
 * stage moves of a real sales pipeline wait for R1-32's own plan and a server model.
 */

/** The funnel order of the columns. */
export const PIPELINE_STAGES = [
  "setup",
  "exploring",
  "activated",
  "lapsed",
] as const satisfies readonly OperatorLeadStage[];

/** How the Leads screen shows its rows. */
export type LeadsView = "list" | "board";

export const LEADS_VIEWS = ["list", "board"] as const satisfies readonly LeadsView[];

export interface PipelineColumn<L> {
  stage: OperatorLeadStage;
  leads: L[];
}

/**
 * The board's columns. Inside a column the lead that needs a call first leads: the soonest trial
 * end (an ended trial, longest ago first), then those with no trial end by newest sign-up. A lead
 * whose stage this build does not know is left out, never put in a wrong column.
 */
export function pipelineColumns<
  L extends Pick<OperatorLead, "stage" | "trialEndsAt" | "createdAt" | "tenantId">,
>(leads: readonly L[]): PipelineColumn<L>[] {
  return PIPELINE_STAGES.map((stage) => ({
    stage,
    leads: leads.filter((l) => l.stage === stage).sort(byUrgency),
  }));
}

function byUrgency(
  a: Pick<OperatorLead, "trialEndsAt" | "createdAt" | "tenantId">,
  b: Pick<OperatorLead, "trialEndsAt" | "createdAt" | "tenantId">,
): number {
  if (a.trialEndsAt && b.trialEndsAt && a.trialEndsAt !== b.trialEndsAt)
    return a.trialEndsAt < b.trialEndsAt ? -1 : 1;
  if (a.trialEndsAt && !b.trialEndsAt) return -1;
  if (!a.trialEndsAt && b.trialEndsAt) return 1;
  if (a.createdAt !== b.createdAt) return a.createdAt > b.createdAt ? -1 : 1;
  return a.tenantId.localeCompare(b.tenantId);
}

/** A saved view word read back: anything else is the list. */
export function parseLeadsView(value: unknown): LeadsView {
  return value === "board" ? "board" : "list";
}
