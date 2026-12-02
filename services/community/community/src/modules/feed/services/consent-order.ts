/*
 * ACA-2584 (D-A): which Consent Centre answer community keeps for an athlete and kind. safety
 * orders its answers by the latest decision on record (`decisionsThrough`, kept in `cc_*_at`) and
 * then by when it read the answer (`resolvedAt`, kept in `cc_*_resolved_at`), exactly as people's
 * mirror does: never by the standing decision's own time, which can be older than a decision it
 * outranks (a guardian's own no at t1 stands over a second guardian's yes at t2). Ordering by that
 * time let a stale yes (kept at t2) block the no that stands. Pure; times only.
 */

/** The ordering keys of one answer: `at` = `decisionsThrough`, `resolvedAt` = when safety read it. */
export interface CentreOrder {
  at: Date;
  resolvedAt: Date;
}

/**
 * May `next` replace the answer kept (`have`)? Yes when nothing is kept, when it was made on later
 * decisions, or on the same decisions when it was read at the same time or later (a re-announcement
 * after the academy's re-ask setting changed). A kept answer with no read time (from before these
 * keys) is ordered by its own time.
 */
export function centreAnswerNewer(
  have: { at: Date | null; resolvedAt: Date | null },
  next: CentreOrder,
): boolean {
  if (have.at === null) return true;
  const at = next.at.getTime() - have.at.getTime();
  if (at !== 0) return at > 0;
  return next.resolvedAt.getTime() >= (have.resolvedAt ?? have.at).getTime();
}

/** The ordering keys of an announcement or a re-read; an older one carries only its own time. */
export function centreOrderOf(msg: {
  occurredAt: string;
  decisionsThrough?: string | null;
  resolvedAt?: string | null;
}): CentreOrder {
  return {
    at: new Date(msg.decisionsThrough ?? msg.occurredAt),
    resolvedAt: new Date(msg.resolvedAt ?? msg.occurredAt),
  };
}
