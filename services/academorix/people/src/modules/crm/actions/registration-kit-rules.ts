/**
 * Kit handed out from stock at registration (ACA-1912, ID-5): the pure rules of the registration
 * side, kept apart from the endpoints so they are tested without the Encore runtime. Which
 * registrations may still be handed kit, which decisions put it back on the shelf, the key a
 * reversal runs under, and how the put-back outbox (`registration-kit-outbox.ts`) retries a
 * reversal commerce could not take: backoff, the attempts before a dead letter, and which
 * refusals no retry can change.
 *
 * Follow-ups (CTO rulings, 30 Nov): what people knows about a registration's kit (`KitState`) and
 * when that lets a decision skip its outbox row (`decisionStagesKitPutBack`); the hand-out's guard
 * row, armed before commerce is asked and relayed only if the hand-out never settles it
 * (`KIT_GUARD_HOLD_MS`, `guardNeedsReversal`).
 */
import { createHash } from "node:crypto";

import {
  checkRegistrationDecision,
  REGISTRATION_TRANSITIONS,
  type RegistrationDecision,
  type RegistrationStatus,
} from "@academorix/domain";

/** Whether a stored status is one of the registration statuses the domain knows. */
export const isRegistrationStatus = (status: string): status is RegistrationStatus =>
  Object.hasOwn(REGISTRATION_TRANSITIONS, status);

/**
 * Kit may be handed out while the request is open (the front desk hands it over as the family
 * registers) and once it is accepted (the member's starter kit). A declined or withdrawn request
 * is closed: it gets nothing, and what it was given went back on the shelf.
 */
export const KIT_HAND_OUT_STATUSES: readonly RegistrationStatus[] = [
  "submitted",
  "in_review",
  "waitlisted",
  "accepted",
];

/** Whether a registration in this stored status may be handed kit. */
export const kitHandOutAllowed = (status: string): boolean =>
  isRegistrationStatus(status) && KIT_HAND_OUT_STATUSES.includes(status);

/** The decisions that cancel a registration and so put its kit back: decline and withdraw. */
export const decisionReversesKit = (decision: RegistrationDecision): boolean =>
  decision === "decline" || decision === "withdraw";

/**
 * Whether this decision, applied to a registration in this stored status, will cancel it and so
 * must put its kit back. Only a decision the domain allows counts: a decline the rules refuse
 * (an accepted request, a missing reason) must not take kit back from a member who keeps it.
 */
export function cancelsWithKit(
  status: string,
  decision: RegistrationDecision,
  reason: string | null,
): boolean {
  if (!decisionReversesKit(decision) || !isRegistrationStatus(status)) return false;
  return checkRegistrationDecision({ status }, decision, { reason }) === null;
}

/**
 * Why a reversal was put in the outbox: the decline or withdrawal itself (staged in the decision's
 * transaction), a hand-out that found its registration closed underneath it once its kit was
 * taken (the decision's reversal may have run before that kit existed), or the hand-out's guard:
 * armed before commerce is asked, removed when the hand-out settles, so a hand-out that fails
 * between commerce's commit and its own settle still leaves a row (migration 26).
 */
export type KitReversalPhase = "decision" | "hand_out_raced" | "hand_out_guard";

/** The phases the outbox table accepts (its CHECK constraint lists the same three). */
export const KIT_REVERSAL_PHASES: readonly KitReversalPhase[] = [
  "decision",
  "hand_out_raced",
  "hand_out_guard",
];

/**
 * What people knows about a registration's kit (`registrations.kit_state`, migration 26):
 * - `none`: no hand-out was ever started for it (every create path sets it explicitly,
 *   `KIT_STATE_ON_CREATE`), so no kit can be out;
 * - `attempted`: a hand-out was started; commerce may or may not have taken stock;
 * - `issued`: commerce answered a hand-out with kit on it;
 * - `null`: not decided yet, unknown (the column's default: a registration from before migration
 *   26, when kit could already be handed out without people recording it, or a row written by
 *   anything that did not set it). Never read as issued, and never as `none`: a decision still
 *   stages its put-back row for it.
 * Only commerce's internal hand-out takes stock for a registration, and only people's hand-out
 * calls it, so `none` is knowledge, not a guess.
 */
export type KitState = "none" | "attempted" | "issued";

/** The values the column's CHECK constraint accepts (null aside). */
export const KIT_STATES: readonly KitState[] = ["none", "attempted", "issued"];

/**
 * The `kit_state` every create path writes, explicitly (CTO ruling, 30 Nov): the column's default
 * is NULL ("not decided yet"), so a new registration says `none` only because its creator decided
 * it: nothing has been handed out for a request that did not exist a moment ago.
 */
export const KIT_STATE_ON_CREATE = "none" as const satisfies KitState;

/** A stored `kit_state` as people reads it: a known state, or null for anything else (unknown). */
export const kitStateOf = (stored: unknown): KitState | null =>
  KIT_STATES.find((k) => k === stored) ?? null;

/**
 * Whether a decision that cancels a registration must stage its put-back row: always, unless
 * people KNOWS no kit was handed out (`none`). Unknown (`null`), a started hand-out and issued kit
 * all stage the row: a needless row costs one relay call that finds nothing, a missing one leaves
 * kit out for good.
 */
export const decisionStagesKitPutBack = (state: KitState | null): boolean => state !== "none";

/**
 * How long a hand-out's guard row waits before the relay may run it. The hand-out removes it (or
 * stages its own put-back) as soon as commerce answers, so the relay only meets a guard whose
 * hand-out died on the way. Well above any request's lifetime, so a guard is never run while its
 * hand-out may still take stock.
 */
export const KIT_GUARD_HOLD_MS = 15 * 60_000;

/**
 * Whether the relay, meeting a guard row, must put the registration's kit back: only when the
 * registration is closed now (declined, withdrawn, or gone). A guard of a registration still open
 * is finished without calling commerce: its kit was handed out legitimately, and a later decline
 * stages its own row (it sees `kit_state` past `none`).
 */
export const guardNeedsReversal = (status: string | null): boolean =>
  status === null || !kitHandOutAllowed(status);

/**
 * The Idempotency-Key a reversal runs under in commerce: derived from the registration, the phase
 * and the client's own key, so a retried decision (or every retry of its outbox row) replays its
 * own reversal while each phase (and a later decision) gets a key of its own. 8–160 of
 * [A-Za-z0-9_.:-], as commerce requires.
 */
export function reverseKitKey(
  registrationId: string,
  phase: KitReversalPhase,
  clientKey: string,
): string {
  const digest = createHash("sha256")
    .update(`${registrationId}\u0000${phase}\u0000${clientKey}`)
    .digest("hex");
  return `kitrev.${digest.slice(0, 48)}`;
}

/**
 * Attempts the outbox makes before it gives a reversal up as a dead letter and raises the alert.
 * With the backoff below that is about three hours of retrying (30 s, 1, 2, 4, 8, 16, 32 minutes,
 * then hourly), long enough to ride out a commerce outage or a deploy.
 */
export const KIT_REVERSAL_MAX_ATTEMPTS = 10;

/** First wait after a failed attempt. */
export const KIT_REVERSAL_BASE_BACKOFF_MS = 30_000;

/** The longest wait between two attempts. */
export const KIT_REVERSAL_MAX_BACKOFF_MS = 60 * 60_000;

/**
 * How long the outbox waits after its `attempts`-th failed attempt before the next one: doubling
 * from 30 seconds, capped at an hour. `attempts` counts failures so far, from 1.
 */
export function kitReversalBackoffMs(attempts: number): number {
  const n = Math.max(1, Math.trunc(attempts));
  return Math.min(KIT_REVERSAL_MAX_BACKOFF_MS, KIT_REVERSAL_BASE_BACKOFF_MS * 2 ** (n - 1));
}

/**
 * Error codes no retry can change: the request itself is wrong (a malformed key or id, a key used
 * for something else, a caller commerce does not accept). Retrying them would only delay the
 * alert, so the first one dead-letters the row. Everything else (unavailable, internal, deadline,
 * aborted, a network error with no code) is commerce being down or busy, and is retried.
 */
export const KIT_REVERSAL_PERMANENT_CODES: readonly string[] = [
  "invalid_argument",
  "failed_precondition",
  "permission_denied",
  "unauthenticated",
  "not_found",
];

/** What the outbox does with a row after one attempt. */
export type KitReversalOutcome =
  | { kind: "done"; attempts: number }
  | { kind: "retry"; attempts: number; delayMs: number }
  | { kind: "dead_letter"; attempts: number };

/**
 * The outcome of one attempt on a row that had failed `attemptsBefore` times: `errorCode` is null
 * when commerce took the reversal (or answered that nothing was left to put back), else the
 * error's code (`"unknown"` when it had none). The `KIT_REVERSAL_MAX_ATTEMPTS`-th failure, or any
 * permanent refusal, dead-letters the row.
 */
export function kitReversalOutcome(
  attemptsBefore: number,
  errorCode: string | null,
): KitReversalOutcome {
  const attempts = Math.max(0, Math.trunc(attemptsBefore)) + 1;
  if (errorCode === null) return { kind: "done", attempts };
  if (KIT_REVERSAL_PERMANENT_CODES.includes(errorCode) || attempts >= KIT_REVERSAL_MAX_ATTEMPTS)
    return { kind: "dead_letter", attempts };
  return { kind: "retry", attempts, delayMs: kitReversalBackoffMs(attempts) };
}
