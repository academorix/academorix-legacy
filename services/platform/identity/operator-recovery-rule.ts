/*
 * Operator recovery as pure rules (ACA-2707): no Encore, no database, no clock of its own.
 * operator-recovery.ts feeds them the stored request and the approver's facts.
 *
 * An operator who can use none of their second factors (a lost phone, a passkey on a device they no
 * longer have) asks for recovery from the Ops sign-in after the email link. Asking restores nothing:
 *
 *   1. the request waits (the platform setting `identity.operatorRecovery.waitHours`: 24 hours by
 *      default and never fewer, so a setting can lengthen the wait but no operator can shorten it),
 *      shown to the requester;
 *   2. after it, ANOTHER operator holding `platform_config` approves, with a second factor proved in
 *      the last few minutes on their own session; the requester can never approve their own request,
 *      and an operator without `platform_config` or without a fresh factor is refused;
 *   3. the approval clears every factor of the requester in the same transaction (the factors they
 *      can no longer use: operator-factor-reset.ts; their sessions end too) and the Support Service
 *      reopens their roster enrolment window until `usable_until`. So the requester's NEXT sign-in
 *      (a session made after the approval) can enrol a new passkey or authenticator app, once,
 *      within RECOVERY_USABLE_MS (24 hours from the approval), even though the account had a factor
 *      (ACA-2707 wave 0: the enrolment deadlock of a passkey-only operator who never proved it);
 *      that enrolment issues new backup codes in the same transaction that spends the approval. The
 *      approval itself opens only RECOVERY_ENROL_PATHS (deny by default), stamps no factor on any
 *      session and grants no operator authority: Ops opens only after the new factor is proved.
 *
 * A request never ends by itself without a trace: a pending one waits until an operator decides it
 * (approve or decline, both recorded) or the requester withdraws it (cancelled, recorded), and an
 * approval that was not used lapses at `usable_until`, which the requester sees and which is
 * recorded the first time it is read.
 */

/** No approval before the request is this old: the default and the floor of the wait. */
export const RECOVERY_WAIT_MS = 24 * 60 * 60_000;

/** The platform setting that may lengthen the wait (whole hours). */
export const RECOVERY_WAIT_SETTING = "identity.operatorRecovery.waitHours";
/** The wait in hours: never under the 24-hour floor, at most a week. */
export const RECOVERY_WAIT_HOURS_MIN = RECOVERY_WAIT_MS / 3_600_000;
export const RECOVERY_WAIT_HOURS_MAX = 7 * 24;

/** Pure: the wait for a setting value, bounded (anything unreadable or out of range is the floor). */
export function recoveryWaitHours(value: unknown): number {
  return typeof value === "number" &&
    Number.isInteger(value) &&
    value >= RECOVERY_WAIT_HOURS_MIN &&
    value <= RECOVERY_WAIT_HOURS_MAX
    ? value
    : RECOVERY_WAIT_HOURS_MIN;
}
/**
 * An approval may be used (one enrolment) for this long after it was given: 24 hours (ACA-2707 D4),
 * a constant like the wait, so no setting can lengthen it.
 */
export const RECOVERY_USABLE_MS = 24 * 60 * 60_000;

/**
 * The only Better Auth routes an approved recovery opens (ACA-2707 D4, deny by default): starting a
 * NEW authenticator set-up (`/two-factor/enable` makes a new secret and never returns the one an
 * account has; Better Auth refuses it outright while an authenticator is on) and registering a
 * passkey. Every other factor or account route needs a proved factor, whatever the recovery says:
 * `/two-factor/get-totp-uri` returns the account's EXISTING secret, so it is never one of these.
 * A new path here is a security decision: operator-recovery-rule.test.ts pins this list exactly.
 */
export const RECOVERY_ENROL_PATHS: readonly string[] = [
  "/two-factor/enable",
  "/passkey/generate-register-options",
  "/passkey/verify-registration",
];

/**
 * The first code of the set-up a recovery session started (`/two-factor/verify-totp` while two-step
 * is still off): it turns on the NEW secret from `/two-factor/enable`, never an older one (a set-up
 * left unconfirmed is dropped when the recovery session starts, operator-recovery-store.ts). For an
 * authenticator already on it is a code check, not enrolment, and a recovery adds nothing to it.
 */
export const RECOVERY_CONFIRM_PATH = "/two-factor/verify-totp";

/** Pure: may an approved recovery count for this route (and, for the first code, this state)? */
export function recoveryCovers(
  path: string | null | undefined,
  opts: { twoStepOn?: boolean } = {},
): boolean {
  if (typeof path !== "string") return false;
  if (path === RECOVERY_CONFIRM_PATH) return opts.twoStepOn === false;
  return RECOVERY_ENROL_PATHS.includes(path);
}

/** Spelled out (Encore's API parser reads this type in the request views). */
export type RecoveryStatus = "pending" | "approved" | "declined" | "cancelled" | "used" | "lapsed";
export const RECOVERY_STATUSES: readonly RecoveryStatus[] = [
  "pending",
  "approved",
  "declined",
  "cancelled",
  "used",
  "lapsed",
];

/** Pure: may the requester withdraw this request? Only while it is pending (nothing ran yet). */
export const recoveryCancellable = (status: RecoveryStatus): boolean => status === "pending";

export const recoveryStatusOf = (v: unknown): RecoveryStatus =>
  RECOVERY_STATUSES.find((s) => s === v) ?? "lapsed";

export type RecoveryRefusal =
  /** The approver does not hold `platform_config` (or is not on the roster). */
  | "not_allowed"
  /** The approver's session has no second factor proved in the fresh window. */
  | "stale_factor"
  /** The requester tried to decide their own request. */
  | "self"
  /** Already decided, withdrawn, used or lapsed. */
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
