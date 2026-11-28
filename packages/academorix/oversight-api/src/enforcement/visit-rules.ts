import type { DeviceProofKind, VisitRules } from "../contracts/visit-mode";

/*
 * The presence and visit rules the server enforces (IN-8; BACKEND-BRIEF.md section 12, "Rules that the demo only
 * states"). Each is a pure decision over what the store already holds, so the demo adapter and `services/oversight`
 * answer the same refusal: a start with the presence lock on, the lock switched on while only the simulated proof
 * exists, the same inspector too many visits in a row, the notice after repeated attempts, and the device's time
 * that is never later than the server's.
 */

export type StartRefusal = "place_not_confirmed";

/**
 * Whether a visit may start. With the presence lock on, a start needs a start stamp whose judgement allowed it (at
 * the place, by a code, or a supervisor's code); with it off, a start goes on and the stamp, if any, is kept for
 * review. A lock that stays on while the proof fell back to simulated is still enforced: the rule fails closed.
 */
export function startRefusalOf(
  rules: Pick<VisitRules, "presenceLock">,
  startStamp: { startAllowed: boolean } | undefined,
): StartRefusal | null {
  if (rules.presenceLock !== "off" && startStamp?.startAllowed !== true)
    return "place_not_confirmed";
  return null;
}

export type LockRefusal = "simulated_proof_only";

/**
 * Whether a save of the rules may switch the lock ON. Only a change from not-on to on is asked; keeping an on lock or
 * switching it off is never refused for the proof. A lock is only as strong as the device proof behind it.
 */
export function lockRefusalOf(
  before: Pick<VisitRules, "presenceLock">,
  after: Pick<VisitRules, "presenceLock">,
  proof: DeviceProofKind,
): LockRefusal | null {
  return before.presenceLock !== "on" && after.presenceLock === "on" && proof !== "device"
    ? "simulated_proof_only"
    : null;
}

/**
 * How many of an academy's latest finished visits in a row were made by `inspector`. `latestFirst` is the academy's
 * finished visits, newest first, each by its inspector's key.
 */
export function visitsInARowOf(latestFirst: readonly string[], inspector: string): number {
  let n = 0;
  for (const by of latestFirst) {
    if (by !== inspector) break;
    n += 1;
  }
  return n;
}

export type InARowDecision = "ok" | "warn" | "refuse";

/**
 * Planning one more visit by `inspector`: at the limit the planner is warned, or refused (`too_many_in_a_row`) once the
 * authority enforces it. A limit that is not a positive whole number fails closed: every repeat visit is at the limit.
 */
export function inARowDecisionOf(
  inARow: number,
  rules: Pick<VisitRules, "maxVisitsPerInspectorInARow">,
  enforced: boolean,
): InARowDecision {
  const max = rules.maxVisitsPerInspectorInARow;
  const limit = Number.isInteger(max) && max > 0 ? max : 1;
  if (inARow < limit) return "ok";
  return enforced ? "refuse" : "warn";
}

/**
 * After an attempted visit (closed gate, nobody there, locked): the count of attempts at the academy so far,
 * including this one. Below the authority's number a revisit is suggested; at it exactly one notice goes out
 * (never again for later attempts, so a notice is not sent twice).
 */
export function attemptOutcomeOf(
  attempts: number,
  rules: Pick<VisitRules, "attemptsBeforeNotice">,
): { revisitSuggested: boolean; noticeSent: boolean } {
  const before = rules.attemptsBeforeNotice;
  return { revisitSuggested: attempts < before, noticeSent: attempts === before };
}

/**
 * The device's time of an event as kept: as sent, unless it is later than the server's receive time, when it is the
 * receive time (a phone that runs fast). An old time is kept (a worry noticed offline may arrive days late); a time
 * that is not a date is the receive time. Both in milliseconds.
 */
export function keptDeviceTimeMs(deviceMs: number, receivedMs: number): number {
  return Number.isFinite(deviceMs) && deviceMs <= receivedMs ? deviceMs : receivedMs;
}
