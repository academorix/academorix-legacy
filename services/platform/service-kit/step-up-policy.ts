/**
 * @file step-up-policy.ts
 * @description Purpose: "Confirm it's you" before a sensitive act, by the academy's policy
 * (ACA-3565, board SettingsStepUp): `requireStepUpFor(a, action, readers)` asks the fresh second
 * factor the act needs (`requireFresh`, step-up.ts) with the act's own window.
 * Boundary: the rule is `stepUpDemand` in @academorix/domain (step-up-policy.ts); this file only
 * applies it. The service passes its own readers: Encore attributes a `~encore/clients` call to the
 * service whose file makes it, so a shared lib file can't make the calls.
 * Governing contract: platform/service-kit/step-up.ts.
 *
 *   await requireStepUpFor(a, "refunds", stepUpReaders(a), { amountMinor, whenOff })
 *
 * - The platform flag `security.stepUpPolicy` off (a stored answer): `whenOff` runs (today's guard,
 *   if the act had one) and nothing else is asked. A flag that can't be read applies the policy.
 * - Never inside a support session (`actingFor`): an operator never proves the member's factor, so
 *   these acts stay closed there (`requireFresh` refuses).
 * - Only a member's own sign-in can confirm (ACA-3962; step-up-rule.ts `stepUpCallerKind`). An
 *   academy API key (no person to prove a factor) is refused an always-asked act and passes the
 *   academy's own rows (the key itself was made behind a strong confirmation and carries its own
 *   permissions). A delegated member with no session (a chat's approved write, an outside app over
 *   OAuth, a job acting as the member) is refused every act that asks, payout and payroll
 *   included. AuthData the server built itself (a seed, a SYSTEM actor, a test world: it carries
 *   `actorLabel` and no delegation mark) passes, as for the enrolment rule, except on an act that
 *   already had a guard (`whenOff` given): it refuses what that guard refused before.
 * - Payout and payroll (`STEP_UP_SESSION_ONLY_ACTIONS`, ACA-3978) refuse an API key, a delegated
 *   member with no session and a support session (an operator acting for a member) BEFORE the
 *   flag is read: a baseline, so the flag off (today's enrolment rule skips every caller with no
 *   session of their own) never lets them through. For a support session it is defence in depth:
 *   the endpoints are tagged `financial` and the impersonation guard refuses it first.
 * - The academy's rows are read only for an optional act; a read that fails asks (fail closed).
 * - Each kind of change has its own window (board: "Deleting a team in that time would still
 *   ask"): after the fresh check, identity's ledger (`claim`, identity.claimStepUpProof) must say the
 *   session's latest proof was made by the "Confirm it's you" prompt and is bound to this kind (the
 *   first kind that used it) or to nothing yet. "Every time" needs a proof nothing has used, and
 *   spends it. No ledger reader, or no answer, asks again (fail closed).
 * - Call it after the permission check, so a caller without the permission learns nothing.
 */
import {
  isStepUpAlwaysAction,
  isStepUpSessionOnlyAction,
  parseStepUpPolicy,
  stepUpDemand,
  stepUpPolicyEnforced,
  type StepUpAction,
} from "@academorix/domain";

import type { AuthData } from "./auth-data";
import { coded } from "./errors";
import {
  STEP_UP_REQUIRED,
  STEP_UP_STRONG_REQUIRED,
  requireFresh,
  type SecondFactorEnrolledCall,
} from "./step-up";
import {
  freshWindowMs,
  stepUpBaselineAnswer,
  stepUpCallerAnswer,
  stepUpCallerKind,
  type FreshCaller,
  type StepUpBaselineAnswer,
  type StepUpCaller,
  type StepUpCallerAnswer,
} from "./step-up-rule";

/** What a service asks identity's step-up ledger: may the session's latest proof confirm `act`? */
export interface StepUpClaimRequest {
  act: StepUpAction;
  /** The act's window for this caller (the realm's may be shorter), in minutes. */
  windowMinutes: number;
}

/** How a service reads what the rule needs (its own `~encore/clients` calls). */
export interface StepUpPolicyReaders {
  /** `config.platformCapabilityFlag({ key: STEP_UP_POLICY_FLAG })`. */
  flag(): Promise<{ on: boolean; source: string }>;
  /** The academy's `security.stepUp.actions` value (`settings.tenantValues`); optional acts only. */
  policy?(): Promise<unknown>;
  /** `identity.secondFactorEnrolled`, so a member with nothing to prove is told to turn one on. */
  enrolled?: SecondFactorEnrolledCall;
  /** `identity.claimStepUpProof`: binds the proof to the act's kind (absent: every act asks). */
  claim?(req: StepUpClaimRequest): Promise<{ ok: boolean }>;
}

export interface StepUpForOptions {
  /** A refund's amount in minor units (null = not known yet: it asks). */
  amountMinor?: number | null;
  /** Today's guard, run instead while the flag is off. */
  whenOff?: () => Promise<void> | void;
  /** For tests. */
  now?: number;
}

/** The refusal an API key gets for an always-asked act. */
export const STEP_UP_PERSON_ONLY = "a person signed in as themself confirms this; an API key can't";

/** The refusal a delegated member with no session gets for an act that asks (ACA-3962). */
export const STEP_UP_SESSION_ONLY =
  "confirm this yourself from your own signed-in session; a connected app, a chat or a job acting for you can't";

/**
 * The refusal a support session (an operator acting for a member) gets for payout and payroll,
 * flag or not (ACA-3978 p2).
 */
export const STEP_UP_SUPPORT_SESSION =
  "the member does this from their own signed-in session; a support session can't";

/** Throws the refusal for a caller who can't confirm (an API key, a delegated member, support). */
function refuseCaller(answer: StepUpCallerAnswer | StepUpBaselineAnswer | null): void {
  if (answer === "refuse_api_key")
    throw coded.permissionDenied("step_up_required", STEP_UP_PERSON_ONLY);
  if (answer === "refuse_no_session")
    throw coded.permissionDenied("step_up_required", STEP_UP_SESSION_ONLY);
  if (answer === "refuse_support_session")
    throw coded.permissionDenied("step_up_required", STEP_UP_SUPPORT_SESSION);
}

/** Whether the policy applies now (the flag's stored answer; an unreadable flag applies it). */
export async function stepUpPolicyOn(readers: Pick<StepUpPolicyReaders, "flag">): Promise<boolean> {
  try {
    return stepUpPolicyEnforced(await readers.flag());
  } catch {
    return stepUpPolicyEnforced(null);
  }
}

/** `permission_denied` (`step_up_required` and friends) unless the act's confirmation is fresh. */
export async function requireStepUpFor(
  a: FreshCaller & StepUpCaller & Pick<AuthData, "method" | "sessionRef">,
  action: StepUpAction,
  readers: StepUpPolicyReaders,
  opts: StepUpForOptions = {},
): Promise<void> {
  const kind = stepUpCallerKind(a);
  // ACA-3978: payout and payroll are a member's own session's, whatever the flag says: an API
  // key, a delegated caller and a support session (p2) are refused before the flag is read.
  refuseCaller(stepUpBaselineAnswer(kind, isStepUpSessionOnlyAction(action), !!a.actingFor));
  if (!(await stepUpPolicyOn(readers))) {
    await opts.whenOff?.();
    return;
  }
  const always = isStepUpAlwaysAction(action);
  let policy = null;
  if (!always) {
    try {
      policy = parseStepUpPolicy(readers.policy ? await readers.policy() : undefined);
    } catch {
      policy = null;
    }
  }
  const demand = stepUpDemand(action, { policy, amountMinor: opts.amountMinor });
  // Only a member's own sign-in can confirm (ACA-3962): an API key is refused the always-asked
  // acts, a delegated member with no session every act that asks, and server-built AuthData
  // passes unless the act already had a guard (step-up-rule.ts `stepUpCallerAnswer`).
  const answer = stepUpCallerAnswer(kind, {
    always,
    asks: demand !== null,
    hadGuard: !!opts.whenOff,
  });
  refuseCaller(answer);
  if (answer === "pass" || !demand) return;
  await requireFresh(a, demand.factor, {
    windowMinutes: demand.windowMinutes,
    enrolled: readers.enrolled,
    now: opts.now,
  });
  // Each kind of change has its own window: the ledger binds the proof to this kind.
  const windowMinutes = freshWindowMs(a, demand.windowMinutes) / 60_000;
  let ok = false;
  try {
    ok = readers.claim ? (await readers.claim({ act: action, windowMinutes })).ok === true : false;
  } catch {
    ok = false;
  }
  if (!ok)
    throw coded.permissionDenied(
      "step_up_required",
      demand.factor === "strong" ? STEP_UP_STRONG_REQUIRED : STEP_UP_REQUIRED,
    );
}
