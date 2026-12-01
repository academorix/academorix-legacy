import { defaultSignInPolicy, type SignInPolicy } from "@academorix/domain";
import { warn } from "encore.dev/log";
import { settings } from "~encore/clients";

import {
  SIGN_IN_KEYS,
  SIGN_IN_POLICY_KEYS,
  policyFromSignInValues,
  tightenToFloor,
} from "../functions/sign-in-policy-rules.function";

/*
 * Per-academy and per-organization sign-in policy from the `security.signIn.*` settings
 * (ACA-1463, ID-D13). The pure rules are in sign-in-policy-rules.ts; this file reads the values
 * from the Settings Service (the endpoints are in sign-in-policy-api.ts; no authz import here,
 * since auth.ts reads these through realm-policy.ts) and answers:
 *
 *   signInFloor()                  the platform floor (Ops' platform-scope values), 60 s cache
 *   academySignInPolicy(tenantId)  an academy's policy and whether it opted in, 30 s cache
 *   PUT /identity/academy/sign-in-policy           the academy opts in (or out); opting in
 *                                  copies its older settings into the new keys first
 *   POST /internal/identity/academy-sign-in-policy for tenancy's sign-in context (step e)
 *   POST /internal/identity/sign-in-floor          an organization's saved policy, tightened
 *
 * When the Settings Service can't answer, the last values read (up to an hour old) apply; an
 * academy never read keeps its older settings (not opted in), and the floor is the keys'
 * defaults, which equal the platform defaults.
 */

const FLOOR_TTL_MS = 60_000;
const ACADEMY_TTL_MS = 30_000;
const STALE_MS = 3_600_000;

let floorHit: { at: number; policy: SignInPolicy } | null = null;

/** The platform floor every organization and academy is held to. */
export async function signInFloor(): Promise<SignInPolicy> {
  if (floorHit && Date.now() - floorHit.at < FLOOR_TTL_MS) return floorHit.policy;
  try {
    const { values } = await settings.platformValues({ keys: [...SIGN_IN_POLICY_KEYS] });
    const policy = policyFromSignInValues(values, defaultSignInPolicy("organization"));
    floorHit = { at: Date.now(), policy };
    return policy;
  } catch (e) {
    warn("sign-in floor unavailable; last known or the defaults apply", {
      error: e instanceof Error ? e.name : "error",
    });
    if (floorHit && Date.now() - floorHit.at < STALE_MS) return floorHit.policy;
    return defaultSignInPolicy("organization");
  }
}

export interface AcademySignIn {
  /** The academy turned `security.signIn.*` on; until then its older settings apply. */
  optedIn: boolean;
  policy: SignInPolicy;
}

const academies = new Map<string, { at: number; answer: AcademySignIn }>();

/**
 * The academy's sign-in policy (`ten_…`): its own keys held to the floor once it opted in.
 * `failClosed` (outside assistants' connections, ACA-2715): when the Settings Service can't answer
 * and nothing was read in the last hour, throw instead of answering "not opted in", so a policy
 * that requires single sign-on is never skipped by an outage.
 */
export async function academySignInPolicy(
  tenantId: string,
  failClosed = false,
): Promise<AcademySignIn> {
  const hit = academies.get(tenantId);
  if (hit && Date.now() - hit.at < ACADEMY_TTL_MS) return hit.answer;
  try {
    const { tenants } = await settings.tenantValues({
      tenantIds: [tenantId],
      keys: [SIGN_IN_KEYS.realmPolicy, ...SIGN_IN_POLICY_KEYS],
    });
    const values = tenants[0]?.values ?? {};
    const optedIn = values[SIGN_IN_KEYS.realmPolicy] === true;
    const answer: AcademySignIn = {
      optedIn,
      policy: optedIn
        ? tightenToFloor(
            policyFromSignInValues(values, defaultSignInPolicy("academy")),
            await signInFloor(),
          )
        : defaultSignInPolicy("academy"),
    };
    if (academies.size > 10_000) academies.clear();
    academies.set(tenantId, { at: Date.now(), answer });
    return answer;
  } catch (e) {
    warn("academy sign-in policy unavailable; last known or the older settings apply", {
      error: e instanceof Error ? e.name : "error",
    });
    if (hit && Date.now() - hit.at < STALE_MS) return hit.answer;
    if (failClosed) throw new Error("academy_sign_in_policy_unavailable", { cause: e });
    return { optedIn: false, policy: defaultSignInPolicy("academy") };
  }
}

/** Tests and the opt-in forget what was read. */
export function forgetSignInPolicies(tenantId?: string): void {
  if (tenantId) academies.delete(tenantId);
  else {
    academies.clear();
    floorHit = null;
  }
}
