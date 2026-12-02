import { warn } from "encore.dev/log";
import { settings } from "~encore/clients";

import {
  STEP_UP_NUMBERS,
  stepUpNumberProblem,
  type StepUpNumber,
} from "../../identity/functions/settings.function";

/*
 * The emailed step-up code's numbers in force (ID-D11, ACA-1447): the platform settings
 * `identity.stepUp.resendSeconds` and `identity.stepUp.sendLimit` (Ops > Platform settings), read in
 * this process for a minute at a time. The constants in step-up.ts are the seed; a failed read keeps
 * the last known values, else the seed; a stored value outside its bounds reads as the seed.
 */

export interface StepUpPolicy {
  resendSeconds: number;
  sendLimit: number;
}

const SEED: StepUpPolicy = {
  resendSeconds: STEP_UP_NUMBERS.resendSeconds.default,
  sendLimit: STEP_UP_NUMBERS.sendLimit.default,
};
const TTL_MS = 60_000;
const NAMES = Object.keys(STEP_UP_NUMBERS) as StepUpNumber[];
const keyOf = (n: StepUpNumber) => `identity.stepUp.${n}`;

/** The policy for a set of stored values: each number inside its bounds, else its seed. */
export function policyFrom(values: Record<string, unknown>): StepUpPolicy {
  const out = { ...SEED };
  for (const n of NAMES) {
    const v = values[keyOf(n)];
    if (stepUpNumberProblem(n, v) === null) out[n] = Number(v);
  }
  return out;
}

let hit: { at: number; policy: StepUpPolicy } | null = null;
let pinned: StepUpPolicy | null = null;

/** Test seam (`encore test` only): pin the policy, or `null` to read the settings again. */
export function stepUpPolicyForTest(p: Partial<StepUpPolicy> | null): void {
  pinned = p ? { ...SEED, ...p } : null;
  hit = null;
}

export async function stepUpPolicy(now = Date.now()): Promise<StepUpPolicy> {
  if (pinned) return pinned;
  if (hit && now - hit.at < TTL_MS) return hit.policy;
  let policy: StepUpPolicy;
  try {
    policy = policyFrom((await settings.platformValues({ keys: NAMES.map(keyOf) })).values);
  } catch (e) {
    warn("step-up code policy unavailable; the last known values or the seed apply", {
      error: e instanceof Error ? e.message : String(e),
    });
    policy = hit?.policy ?? SEED;
  }
  hit = { at: now, policy };
  return policy;
}
