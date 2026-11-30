/**
 * Kit handed out from stock at registration (ACA-1912, ID-5): the pure rules of the registration
 * side, kept apart from the endpoints so they are tested without the Encore runtime. Which
 * registrations may still be handed kit, which decisions put it back on the shelf, and the key a
 * reversal runs under.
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
 * When a reversal runs: before the decision commits, after it commits (catches a hand-out that
 * raced the decision), or from a hand-out that found its registration closed underneath it.
 */
export type KitReversalPhase = "before_decision" | "after_decision" | "hand_out_raced";

/**
 * The Idempotency-Key a reversal runs under in commerce: derived from the registration, the phase
 * and the client's own key, so a retried decision replays its own reversal while each phase (and
 * a later decision) gets a key of its own. 8–160 of [A-Za-z0-9_.:-], as commerce requires.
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
