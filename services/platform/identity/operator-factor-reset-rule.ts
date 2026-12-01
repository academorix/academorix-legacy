/*
 * "Reset second step" on the Ops roster as pure rules (ACA-2707 wave 0): no Encore, no database, no
 * clock of its own. operator-factor-reset-requests.ts feeds them the stored request and the facts of
 * the operator acting (read again from the roster and their own session, never from the request).
 *
 * Clearing another operator's factors takes TWO operators, neither of them the target:
 *
 *   1. an operator holding `roster` asks, with a reason and a second factor of their own proved in
 *      the last few minutes; never for themselves, only for someone on the roster;
 *   2. ANOTHER operator holding `roster` or `platform_config` approves, with their own fresh second
 *      factor, within FACTOR_RESET_OPEN_MS of the ask. The asker can never approve (one person is
 *      never enough) and the target can never approve their own reset;
 *   3. the approval clears every factor of the target in the same transaction
 *      (operator-factor-reset.ts) and the roster entry goes back to "invited, not yet enrolled".
 *
 * Another operator may decline instead (with the same checks as an approval), and the asker may
 * withdraw their own request while it is pending. A request nobody decided lapses at `expires_at`,
 * recorded the first time it is read. Every step and every refusal is a security event.
 */

/** A request can be approved for this long after it was made; after that it lapses. */
export const FACTOR_RESET_OPEN_MS = 24 * 60 * 60_000;

/** The roster capabilities that may approve or decline someone else's reset request. */
export const FACTOR_RESET_APPROVER_CAPABILITIES: readonly string[] = ["roster", "platform_config"];

/** Spelled out (Encore's API parser reads this type in the request views). */
export type FactorResetStatus = "pending" | "approved" | "declined" | "cancelled" | "lapsed";
export const FACTOR_RESET_STATUSES: readonly FactorResetStatus[] = [
  "pending",
  "approved",
  "declined",
  "cancelled",
  "lapsed",
];

export const factorResetStatusOf = (v: unknown): FactorResetStatus =>
  FACTOR_RESET_STATUSES.find((s) => s === v) ?? "lapsed";

/** Pure: may an operator with these capabilities approve or decline a reset? */
export const mayDecideFactorReset = (capabilities: readonly string[]): boolean =>
  capabilities.some((c) => FACTOR_RESET_APPROVER_CAPABILITIES.includes(c));

export type FactorResetAskRefusal =
  /** The asker does not hold `roster` (or is not on the roster). */
  | "not_allowed"
  /** The asker's session has no second factor proved in the fresh window. */
  | "stale_factor"
  /** The asker named themselves. */
  | "self"
  /** The target is not on the roster. */
  | "not_operator";

/**
 * May this operator ask for this reset? Checked in this order, so someone who may not ask at all
 * learns nothing about the target.
 */
export function factorResetAskVerdict(input: {
  askerId: string;
  targetId: string;
  askerHasRoster: boolean;
  askerFactorFresh: boolean;
  targetOnRoster: boolean;
}): { ok: true } | { ok: false; refusal: FactorResetAskRefusal } {
  if (!input.askerHasRoster) return { ok: false, refusal: "not_allowed" };
  if (!input.askerFactorFresh) return { ok: false, refusal: "stale_factor" };
  if (input.askerId === input.targetId) return { ok: false, refusal: "self" };
  if (!input.targetOnRoster) return { ok: false, refusal: "not_operator" };
  return { ok: true };
}

export type FactorResetDecision = "approve" | "decline" | "cancel";

export type FactorResetRefusal =
  /** Not someone who may take this decision (capability, or a withdrawal by someone else). */
  | "not_allowed"
  /** The deciding session has no second factor proved in the fresh window. */
  | "stale_factor"
  /** The target tried to decide the reset of their own factors. */
  | "self"
  /** The asker tried to approve or decline their own request: a second operator must. */
  | "single_approver"
  /** The target is no longer on the roster (an approval clears only an operator's factors). */
  | "not_operator"
  /** Already decided, withdrawn or lapsed. */
  | "not_pending";

/** The status a stored request reads as now: a pending one past `expiresAt` has lapsed. */
export function factorResetStatusNow(input: {
  status: FactorResetStatus;
  expiresAt: Date | string;
  now: number;
}): FactorResetStatus {
  if (input.status !== "pending") return input.status;
  const until = new Date(input.expiresAt).getTime();
  return Number.isFinite(until) && input.now < until ? "pending" : "lapsed";
}

/**
 * May this operator take this decision on this request now? Checked in this order, so someone who
 * may not decide at all learns nothing about the request's state.
 *
 *   cancel    only the operator who asked, still holding `roster`, while it is pending
 *   approve / decline   `roster` or `platform_config`, a fresh factor, neither the target nor the
 *                       asker, while it is pending and not past `expiresAt`; an approval also
 *                       needs the target still on the roster
 */
export function factorResetDecisionVerdict(input: {
  decision: FactorResetDecision;
  status: FactorResetStatus;
  requestedBy: string;
  targetId: string;
  deciderId: string;
  deciderCapabilities: readonly string[];
  deciderFactorFresh: boolean;
  /** The target is on the roster now (read again at the decision). */
  targetOnRoster: boolean;
  expiresAt: Date | string;
  now: number;
}): { ok: true } | { ok: false; refusal: FactorResetRefusal } {
  const status = factorResetStatusNow({
    status: input.status,
    expiresAt: input.expiresAt,
    now: input.now,
  });
  if (input.decision === "cancel") {
    if (input.deciderId !== input.requestedBy || !input.deciderCapabilities.includes("roster"))
      return { ok: false, refusal: "not_allowed" };
    if (status !== "pending") return { ok: false, refusal: "not_pending" };
    return { ok: true };
  }
  if (!mayDecideFactorReset(input.deciderCapabilities))
    return { ok: false, refusal: "not_allowed" };
  if (!input.deciderFactorFresh) return { ok: false, refusal: "stale_factor" };
  if (input.deciderId === input.targetId) return { ok: false, refusal: "self" };
  if (input.deciderId === input.requestedBy) return { ok: false, refusal: "single_approver" };
  if (status !== "pending") return { ok: false, refusal: "not_pending" };
  if (input.decision === "approve" && !input.targetOnRoster)
    return { ok: false, refusal: "not_operator" };
  return { ok: true };
}
