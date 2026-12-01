import type { LeadStage } from "@academorix/domain";

/*
 * The leads page's pure model (LeadsBoardP1): the built-in views and their counts, the term the
 * "won" and "lost" views count over, the open stage columns the board draws before its Closed
 * column, the card's follow-up tag and the board's sort. The stage machine stays on the server
 * (`lead.moves`, `checkLeadMove`); this only groups and words what the lead read already says.
 */

/** The fields of a lead this model reads (a `LeadView` fits). */
export interface LeadFacts {
  stage: LeadStage;
  ownerUserId: string | null;
  followUpOn: string | null;
  followUp: "none" | "scheduled" | "due" | "overdue";
  stageChangedAt: string;
  lastActivityAt: string | null;
  createdAt: string;
}

/** The views strip, in the board's order. */
export const LEAD_VIEWS = ["open", "unassigned", "won", "lost"] as const;
export type LeadViewId = (typeof LEAD_VIEWS)[number];

export const toLeadView = (v: string): LeadViewId | undefined => LEAD_VIEWS.find((x) => x === v);

/** The stages the board draws as columns; won and lost share the Closed column after them. */
export const OPEN_STAGES = ["new", "contacted", "trial_booked", "trial_done", "offer"] as const;
export const CLOSED_STAGES = ["won", "lost"] as const;

export const isOpenLead = (l: Pick<LeadFacts, "stage">) => l.stage !== "won" && l.stage !== "lost";

/** The term the closed views count over: the active season's days, or every day when none. */
export interface Term {
  from: string;
  to: string;
}

export function activeTerm(
  seasons: readonly { status: string; startsOn: string; endsOn: string }[] | undefined,
): Term | null {
  const s = seasons?.find((x) => x.status === "active");
  return s ? { from: s.startsOn, to: s.endsOn } : null;
}

/** Closed inside the term (by the day it reached won or lost). */
export function closedInTerm(l: Pick<LeadFacts, "stageChangedAt">, term: Term | null): boolean {
  if (!term) return true;
  const day = l.stageChangedAt.slice(0, 10);
  return day >= term.from && day <= term.to;
}

export function inView(l: LeadFacts, view: LeadViewId, term: Term | null): boolean {
  switch (view) {
    case "open":
      return isOpenLead(l);
    case "unassigned":
      return isOpenLead(l) && l.ownerUserId === null;
    case "won":
    case "lost":
      return l.stage === view && closedInTerm(l, term);
  }
}

export function viewCounts(
  leads: readonly LeadFacts[],
  term: Term | null,
): Record<LeadViewId, number> {
  const out: Record<LeadViewId, number> = { open: 0, unassigned: 0, won: 0, lost: 0 };
  for (const l of leads) for (const v of LEAD_VIEWS) if (inView(l, v, term)) out[v] += 1;
  return out;
}

/** The won and lost views are lists: the board's Closed column only counts them. */
export const viewIsList = (view: LeadViewId) => view === "won" || view === "lost";

/** The card's follow-up tag: Overdue, Today, the day, or none. */
export type FollowUpTag =
  | { kind: "overdue" }
  | { kind: "today" }
  | { kind: "on"; day: string }
  | { kind: "none" };

export function followUpTag(l: Pick<LeadFacts, "followUp" | "followUpOn">): FollowUpTag {
  if (l.followUp === "overdue") return { kind: "overdue" };
  if (l.followUp === "due") return { kind: "today" };
  if (l.followUp === "scheduled" && l.followUpOn) return { kind: "on", day: l.followUpOn };
  return { kind: "none" };
}

/** Overdue follow-ups among the open leads (the first tile's warning line). */
export const overdueCount = (leads: readonly LeadFacts[]) =>
  leads.filter((l) => isOpenLead(l) && l.followUp === "overdue").length;

/** Leads waiting on an answer to an offer (the third tile). */
export const offersWaiting = (leads: readonly LeadFacts[]) =>
  leads.filter((l) => l.stage === "offer").length;

/** The board's sort: the server's order (latest activity first) or the nearest follow-up first. */
export const LEAD_SORTS = ["activity", "followUp", "newest"] as const;
export type LeadSort = (typeof LEAD_SORTS)[number];

export function sortLeads<T extends LeadFacts>(leads: readonly T[], by: LeadSort): T[] {
  const list = [...leads];
  if (by === "followUp")
    // No follow-up day sorts last; ties keep the server's order (sort is stable).
    return list.sort((a, b) => (a.followUpOn ?? "9999").localeCompare(b.followUpOn ?? "9999"));
  if (by === "newest") return list.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return list;
}
