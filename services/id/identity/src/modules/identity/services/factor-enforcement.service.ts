import { fromPublicId } from "@academorix/db";
import { CONSOLE_ROLE_KEYS } from "@academorix/iam";
import { DEFAULT_GRACE_DAYS } from "@academorix/identity";
import { warn } from "encore.dev/log";
import { settings } from "~encore/clients";

import { db } from "../../../infra/database";
import { laterOf, recoveryEnrolUntilOf } from "../actions/member-recovery-store";
import {
  graceStart,
  resetEnrolUntilOf,
  securityStatusFrom,
} from "../../security/functions/security-status.function";

/*
 * The academy's second-factor policy, enforced (BL 3.1; settings `security.factor.requireFor`
 * + `security.factor.graceDays`, edited on Settings → Security). The authHandler asks
 * `factorEnrolmentDue` for every member request in an academy:
 *
 *   - the policy doesn't cover the member's roles there, or they have a passkey / two-step AND
 *     unused backup codes (ACA-2764: codes are part of the requirement): nothing changes;
 *   - covered, not enrolled, inside the grace period: nothing is blocked — the apps show the
 *     banner from `GET /identity/me/security` (graceEndsAt);
 *   - covered, not enrolled, grace over: the request's grants are removed (auth.ts), so every
 *     academy endpoint answers as for a member without access until they enrol. Identity's own
 *     account and enrolment endpoints, sign-out and switching academy keep working;
 *   - an owner or admin of the academy reset the member's second step (ACA-2767,
 *     staff-factor-reset.ts): while its 7-day set-up window is open and they have no factor,
 *     enrolment is due at once, with or without a policy and whatever its grace period says: the
 *     grants are removed as above, so every app (console, mobile) lands on set-up. Once they enrol,
 *     or the window has closed, the policy above applies again;
 *   - the member recovered their own account (ACA-2768, member-recovery.ts): the 24-hour set-up
 *     window that follows the clearing works the same way, in every academy they belong to (the
 *     later of the two windows counts).
 *
 * Not applied to API keys or Impersonation Sessions (the operator path is unchanged). A "not
 * due" answer is cached in-process for 30 s; a "due" one never is, so enrolling unblocks the
 * very next request. A reset forgets the member's cached answers (`forgetFactorAnswers`), and it
 * ends every session of theirs anyway.
 */

const CONSOLE_ROLES = new Set<string>(CONSOLE_ROLE_KEYS);
const POLICY_TTL_MS = 60_000;
const NOT_DUE_TTL_MS = 30_000;

interface Policy {
  requireFor: string[];
  graceDays: number;
}

const policies = new Map<string, { at: number; policy: Policy | null }>();
const notDue = new Map<string, number>();

/** The academy's policy (60 s in-process); null when settings can't answer (fails open). */
async function policyOf(tenantID: string): Promise<Policy | null> {
  const hit = policies.get(tenantID);
  if (hit && Date.now() - hit.at < POLICY_TTL_MS) return hit.policy;
  let policy: Policy | null = null;
  try {
    const r = await settings.tenantValues({
      tenantIds: [tenantID],
      keys: ["security.factor.requireFor", "security.factor.graceDays"],
    });
    const v = r.tenants[0]?.values ?? {};
    const requireFor = v["security.factor.requireFor"];
    const graceDays = v["security.factor.graceDays"];
    policy = {
      requireFor: Array.isArray(requireFor) ? requireFor.filter((x) => typeof x === "string") : [],
      graceDays: typeof graceDays === "number" ? graceDays : DEFAULT_GRACE_DAYS,
    };
  } catch (e) {
    // shortcut: a settings outage lets the request through un-gated, like the rate limits.
    warn("factor enforcement: settings unavailable", { error: String(e) });
    return null;
  }
  if (policies.size > 10_000) policies.clear();
  policies.set(tenantID, { at: Date.now(), policy });
  return policy;
}

/** Whether the member must enrol a second factor before using this academy (grace over). */
export async function factorEnrolmentDue(
  userID: string,
  tenantID: string,
  roles: readonly string[],
  now = new Date(),
): Promise<boolean> {
  if (!roles.some((r) => CONSOLE_ROLES.has(r))) return false; // families and athletes
  const key = `${userID}:${tenantID}`;
  const cached = notDue.get(key);
  if (cached && now.getTime() - cached < NOT_DUE_TTL_MS) return false;
  // A settings outage leaves the policy unknown (fails open); a reset's window still applies.
  const policy = await policyOf(tenantID);
  const applies = !!policy && roles.some((r) => policy.requireFor.includes(r));
  // Staff are read even without a policy: an academy's reset makes set-up due on its own (ACA-2767).
  const uid = fromPublicId("user", userID);
  const row = await db.queryRow<{ passkeys: number; totp: boolean | null; codes: number }>`
    SELECT (SELECT count(*)::int FROM passkey WHERE "userId" = ${uid}) AS passkeys,
           (SELECT "twoFactorEnabled" FROM "user" WHERE id = ${uid}) AS totp,
           (SELECT count(*)::int FROM backup_codes
             WHERE user_id = ${uid} AND used_at IS NULL AND NOT pending) AS codes`;
  const factors = { passkeys: row?.passkeys ?? 0, totp: row?.totp === true };
  const codes = row?.codes ?? 0;
  let due = false;
  // ACA-2764: met means a second factor AND unused backup codes; ACA-2767: a reset applies without a policy.
  if (!((factors.totp || factors.passkeys > 0) && codes > 0)) {
    const resetEnrolUntil = laterOf(
      await resetEnrolUntilOf(userID, tenantID),
      await recoveryEnrolUntilOf(uid),
    );
    // The grace period starts the first time identity sees the policy apply (as on me/security).
    const graceStartedAt = applies ? await graceStart(userID, tenantID, true) : null;
    due = securityStatusFrom({
      roles,
      policy,
      graceStartedAt,
      factors,
      backupCodesRemaining: codes,
      resetEnrolUntil,
      // The stamp is the database's clock: never evaluate "before" it (a 0-day grace).
      now: new Date(Math.max(now.getTime(), graceStartedAt?.getTime() ?? 0)),
    }).enrolmentDue;
  }
  if (!due) {
    if (notDue.size > 50_000) notDue.clear();
    notDue.set(key, now.getTime());
  }
  return due;
}

/**
 * Forget the cached "not due" answers of one member (every academy): called after an academy's
 * reset (staff-factor-reset.ts) so this instance asks again on their next request. Another
 * instance's cached answer lasts at most `NOT_DUE_TTL_MS`, and the reset ends every session anyway.
 */
export function forgetFactorAnswers(userID: string): void {
  const prefix = `${userID}:`;
  for (const key of notDue.keys()) if (key.startsWith(prefix)) notDue.delete(key);
}

/** Test hook: forget the cached policies and answers. */
export function resetFactorEnforcement(): void {
  policies.clear();
  notDue.clear();
}
