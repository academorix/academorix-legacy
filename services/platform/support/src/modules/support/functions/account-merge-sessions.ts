import type { AuditInput } from "#lib/audit";

/*
 * ACA-3117 (CTO triage, 2 Dec): an account merge ends every open Impersonation Session of the merged
 * account B at once, instead of leaving it to its grant's expiry (up to 72 hours, or 7 days for a
 * long grant). Pure: the listener (../listeners/account-merged.listener.ts) reads and ends the rows.
 *
 *   WHICH   every `active` session where B is the member being accessed (`member_user_id`) or the
 *           operator doing the accessing (`operator_user_id`). The kept account A's sessions are
 *           never touched: A did not change, and a grant B gave that moved to A opens A from now on.
 *   HOW     the row is ended with `end_reason = 'account_merged'` and its Better Auth session is
 *           deleted (identity.endImpersonation); the authHandler refuses an ended row on its next
 *           read, and identity already refuses a session whose operator or member account is closed
 *           (auth.service.ts `supportAccessOf`), from the moment the merge commits.
 *   AUDIT   one `support_session.ended` line per ended session in the academy it was in (an
 *           account grant's session: the academy the grant came from; none, no line), ids only:
 *           the session, its grant and the merge, never a name, an address or a reason.
 *   SEAT    the operator roster is NOT moved: an operator merged into another account does not hand
 *           the seat to it (identity's merge result says so: account-merge-rule.ts
 *           `OPERATOR_SEAT_NOT_CARRIED`).
 */

/** `impersonation_sessions.end_reason` of a session ended by an account merge. */
export const MERGE_SESSION_END_REASON = "account_merged";

/** The system actor's name on the audit line. */
export const MERGE_SESSION_ACTOR = "Account merge";

/** What the audit line needs of one ended session (the row's own ids, public). */
export interface MergedSessionFacts {
  sessionId: string;
  grantId: string;
  /** Which side of the session the merged account was. */
  side: "member" | "operator";
}

/** Pure: which side of a session the merged account is, or null when it is neither. */
export function mergedSideOf(
  s: { memberUserId: string; operatorUserId: string },
  mergedUserId: string,
): MergedSessionFacts["side"] | null {
  if (s.memberUserId === mergedUserId) return "member";
  if (s.operatorUserId === mergedUserId) return "operator";
  return null;
}

/**
 * Pure: the audit line of one session ended by a merge, in the academy at `scopePath`. Ids only; the
 * dedupe key is stable per session and merge, so a redelivery that publishes again is deduplicated.
 */
export function mergedSessionAuditInput(
  s: MergedSessionFacts,
  scopePath: string,
  mergeId: string,
): AuditInput {
  return {
    action: "support_session.ended",
    scopePath,
    target: {
      type: "support_session",
      id: s.sessionId,
      label: "Ended by an account merge",
      parent: { type: "support_grant", id: s.grantId },
    },
    changes: [
      { field: "status", before: "active", after: "ended", class: "public" },
      { field: "endReason", after: MERGE_SESSION_END_REASON, class: "internal" },
      { field: "mergedSide", after: s.side, class: "internal" },
      { field: "mergeId", after: mergeId, class: "internal" },
    ],
    dedupeKey: `support.session-merged:${s.sessionId}:${mergeId}`,
  };
}
