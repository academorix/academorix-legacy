import type { Em } from "./context";
import { ModerationRow, ReportRow } from "./entities";

/*
 * Is an item still under review (PR 874 re-review, findings C and D)? An open report, a
 * child-safety hold, or an escalation no decision has closed yet. While it is, its author can't
 * delete it, its media is kept, and it stays in the moderation queue — even once removed.
 */

export interface ReviewState {
  openReports: number;
  openChildSafetyReports: number;
  /** An escalation newer than the last decision that closed the review. */
  escalationOpen: boolean;
}

export async function reviewOf(em: Em, targetType: string, uuid: string): Promise<ReviewState> {
  const [reports, actions] = await Promise.all([
    em.find(ReportRow, { targetType, targetId: uuid, state: "open" }),
    em.find(ModerationRow, { targetType, targetId: uuid }, { orderBy: { at: "asc" } }),
  ]);
  let escalationOpen = false;
  for (const x of actions) {
    if (x.action === "escalate") escalationOpen = true;
    else if (x.closesReview) escalationOpen = false;
  }
  return {
    openReports: reports.length,
    openChildSafetyReports: reports.filter((r) => r.reason === "child_safety").length,
    escalationOpen,
  };
}

export const underReview = (r: ReviewState, holdReason: string | null) =>
  r.openReports > 0 || r.escalationOpen || holdReason === "child_safety";

/** The item ids of one kind with an escalation still open, for the queue. */
export async function openEscalations(em: Em, targetType: string): Promise<string[]> {
  const rows = await em.find(
    ModerationRow,
    { targetType, $or: [{ action: "escalate" }, { closesReview: true }] },
    { orderBy: { at: "asc" }, limit: 5000 },
  );
  const open = new Map<string, boolean>();
  for (const x of rows) open.set(x.targetId, x.action === "escalate");
  return [...open].filter(([, o]) => o).map(([id]) => id);
}

/**
 * A live session whose recording is evidence (N1): it was paused for, or reported for, child
 * safety and the lead has not closed that review. No job, window or removal deletes it.
 */
export const liveEvidenceHeld = (l: { reviewHold: boolean; reviewClosedAt?: Date | null }) =>
  l.reviewHold && !l.reviewClosedAt;

/** The academy owner (N4: may end, never resume, a stream paused for review). */
export const isAcademyOwner = (a: { grants: readonly { role?: string | null }[] }) =>
  a.grants.some((g) => g.role === "owner");
