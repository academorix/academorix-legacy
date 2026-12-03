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
 * - An academy API key (no person to prove a factor) is refused an always-asked act and passes the
 *   academy's own rows (the key itself was made behind a strong confirmation and carries its own
 *   permissions). AuthData the server built itself (a seed, a job, a test world) passes, as for the
 *   enrolment rule, except on an act that already had a guard (`whenOff` given): it refuses what
 *   that guard refused before.
 * - The academy's rows are read only for an optional act; a read that fails asks (fail closed).
 * - Call it after the permission check, so a caller without the permission learns nothing.
 */
import {
  isStepUpAlwaysAction,
  parseStepUpPolicy,
  stepUpDemand,
  stepUpPolicyEnforced,
  type StepUpAction,
} from "@academorix/domain";

import type { AuthData } from "./auth-data";
import { coded } from "./errors";
import { requireFresh, secondFactorRuleApplies, type SecondFactorEnrolledCall } from "./step-up";
import type { FreshCaller } from "./step-up-rule";

/** How a service reads what the rule needs (its own `~encore/clients` calls). */
export interface StepUpPolicyReaders {
  /** `config.platformCapabilityFlag({ key: STEP_UP_POLICY_FLAG })`. */
  flag(): Promise<{ on: boolean; source: string }>;
  /** The academy's `security.stepUp.actions` value (`settings.tenantValues`); optional acts only. */
  policy?(): Promise<unknown>;
  /** `identity.secondFactorEnrolled`, so a member with nothing to prove is told to turn one on. */
  enrolled?: SecondFactorEnrolledCall;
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
  a: FreshCaller & Pick<AuthData, "method" | "sessionRef">,
  action: StepUpAction,
  readers: StepUpPolicyReaders,
  opts: StepUpForOptions = {},
): Promise<void> {
  if (!(await stepUpPolicyOn(readers))) {
    await opts.whenOff?.();
    return;
  }
  const always = isStepUpAlwaysAction(action);
  // An act that already had a guard (`whenOff`) keeps refusing what that guard refused.
  if (!a.actingFor && !opts.whenOff && !secondFactorRuleApplies(a)) {
    if (a.method === "api_key" && always)
      throw coded.permissionDenied("step_up_required", STEP_UP_PERSON_ONLY);
    return;
  }
  let policy = null;
  if (!always) {
    try {
      policy = parseStepUpPolicy(readers.policy ? await readers.policy() : undefined);
    } catch {
      policy = null;
    }
  }
  const demand = stepUpDemand(action, { policy, amountMinor: opts.amountMinor });
  if (!demand) return;
  await requireFresh(a, demand.factor, {
    windowMinutes: demand.windowMinutes,
    enrolled: readers.enrolled,
    now: opts.now,
  });
}
