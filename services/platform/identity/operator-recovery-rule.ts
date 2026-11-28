/*
 * Operator recovery as pure rules (ACA-2707): no Encore, no database, no clock of its own.
 * operator-recovery.ts feeds them the stored request and the approver's facts.
 *
 * An operator who can use none of their second factors (a lost phone, a passkey on a device they no
 * longer have) asks for recovery from the Ops sign-in after the email link. Asking restores nothing:
 *
 *   1. the request waits RECOVERY_WAIT_MS (24 hours, a constant: no setting, so no operator can
 *      shorten it), shown to the requester;
 *   2. after it, ANOTHER operator holding `platform_config` approves, with a second factor proved in
 *      the last few minutes on their own session; the requester can never approve their own request,
 *      and an operator without `platform_config` or without a fresh factor is refused;
 *   3. the approval lets the requester's NEXT sign-in (a session made after the approval) enrol a
 *      new passkey or authenticator app, once, within RECOVERY_USABLE_MS; that enrolment issues new
 *      backup codes. The approval itself stamps no factor on any session and grants no operator
 *      authority: Ops opens only after the new factor is really proved.
 *
 * A request never ends by itself without a trace: a pending one waits until an operator decides it
 * (approve or decline, both recorded), and an approval that was not used lapses at `usable_until`,
 * which the requester sees and which is recorded the first time it is read.
 */

/** No approval before the request is this old. */
export const RECOVERY_WAIT_MS = 24 * 60 * 60_000;
/** An approval may be used (one enrolment) for this long after it was given. */
export const RECOVERY_USABLE_MS = 7 * 24 * 60 * 60_000;

/** Spelled out (Encore's API parser reads this type in the request views). */
export type RecoveryStatus = "pending" | "approved" | "declined" | "used" | "lapsed";
export const RECOVERY_STATUSES: readonly RecoveryStatus[] = [
  "pending",
  "approved",
  "declined",
  "used",
  "lapsed",
];

export const recoveryStatusOf = (v: unknown): RecoveryStatus =>
  RECOVERY_STATUSES.find((s) => s === v) ?? "lapsed";

export type RecoveryRefusal =
  /** The approver does not hold `platform_config` (or is not on the roster). */
  | "not_allowed"
  /** The approver's session has no second factor proved in the fresh window. */
  | "stale_factor"
  /** The requester tried to decide their own request. */
  | "self"
  /** Already decided, used or lapsed. */
  | "not_pending"
  /** The waiting period has not passed (approvals only; a decline may come at any time). */
  | "waiting";

export type RecoveryDecision = "approve" | "decline";

/**
 * May this operator decide this request? Checked in this order, so someone who may not decide at
 * all learns nothing about the request's state.
 */
export function recoveryDecisionVerdict(input: {
  decision: RecoveryDecision;
  status: RecoveryStatus;
  requesterId: string;
  approverId: string;
  approverHasPlatformConfig: boolean;
  approverFactorFresh: boolean;
  waitUntil: Date | string;
  now: number;
}): { ok: true } | { ok: false; refusal: RecoveryRefusal } {
  if (!input.approverHasPlatformConfig) return { ok: false, refusal: "not_allowed" };
  if (!input.approverFactorFresh) return { ok: false, refusal: "stale_factor" };
  if (input.requesterId === input.approverId) return { ok: false, refusal: "self" };
  if (input.status !== "pending") return { ok: false, refusal: "not_pending" };
  if (input.decision === "approve") {
    const until = new Date(input.waitUntil).getTime();
    if (!Number.isFinite(until) || input.now < until) return { ok: false, refusal: "waiting" };
  }
  return { ok: true };
}

/**
 * Whether an approved request lets THIS session enrol a new factor now: approved, not used, not
 * lapsed, and the session was made after the approval (the requester signs in again).
 */
export function recoveryLetsSessionEnrol(input: {
  status: RecoveryStatus;
  decidedAt: Date | string | null;
  usableUntil: Date | string | null;
  sessionCreatedAt: Date | string;
  now: number;
}): boolean {
  if (input.status !== "approved" || !input.decidedAt || !input.usableUntil) return false;
  const decided = new Date(input.decidedAt).getTime();
  const until = new Date(input.usableUntil).getTime();
  const session = new Date(input.sessionCreatedAt).getTime();
  return (
    Number.isFinite(decided) &&
    Number.isFinite(until) &&
    Number.isFinite(session) &&
    input.now < until &&
    session > decided
  );
}

/** The status a stored request reads as now: an approval past `usable_until` has lapsed. */
export function recoveryStatusNow(input: {
  status: RecoveryStatus;
  usableUntil: Date | string | null;
  now: number;
}): RecoveryStatus {
  if (input.status !== "approved" || !input.usableUntil) return input.status;
  const until = new Date(input.usableUntil).getTime();
  return Number.isFinite(until) && input.now >= until ? "lapsed" : "approved";
}
