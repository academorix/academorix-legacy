import { fromPublicId } from "@academorix/db";
import { CONSOLE_ROLE_KEYS } from "@academorix/iam";
import { DEFAULT_GRACE_DAYS } from "@academorix/identity";
import { warn } from "encore.dev/log";
import { settings } from "~encore/clients";

import { db } from "./db";
import { graceStart, securityStatusFrom } from "./security-status";

/*
 * The academy's second-factor policy, enforced (BL 3.1; settings `security.factor.requireFor`
 * + `security.factor.graceDays`, edited on Settings → Security). The authHandler asks
 * `factorEnrolmentDue` for every member request in an academy:
 *
 *   - the policy doesn't cover the member's roles there, or they have a passkey / two-step:
 *     nothing changes;
 *   - covered, not enrolled, inside the grace period: nothing is blocked — the apps show the
 *     banner from `GET /identity/me/security` (graceEndsAt);
 *   - covered, not enrolled, grace over: the request's grants are removed (auth.ts), so every
 *     academy endpoint answers as for a member without access until they enrol. Identity's own
 *     account and enrolment endpoints, sign-out and switching academy keep working.
 *
 * Not applied to API keys or Impersonation Sessions (the operator path is unchanged). A "not
 * due" answer is cached in-process for 30 s; a "due" one never is, so enrolling unblocks the
 * very next request.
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

/** Whether the academy's policy covers any of these roles (CON-023; fails open like the gate). */
export async function factorPolicyRequires(
  tenantID: string,
  roles: readonly string[],
): Promise<boolean> {
  if (!roles.some((r) => CONSOLE_ROLES.has(r))) return false;
  const policy = await policyOf(tenantID);
  return !!policy && roles.some((r) => policy.requireFor.includes(r));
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
  const policy = await policyOf(tenantID);
  const applies = !!policy && roles.some((r) => policy.requireFor.includes(r));
  let due = false;
  if (applies) {
    const uid = fromPublicId("user", userID);
    const row = await db.queryRow<{ passkeys: number; totp: boolean | null }>`
      SELECT (SELECT count(*)::int FROM passkey WHERE "userId" = ${uid}) AS passkeys,
             (SELECT "twoFactorEnabled" FROM "user" WHERE id = ${uid}) AS totp`;
    const factors = { passkeys: row?.passkeys ?? 0, totp: row?.totp === true };
    if (!factors.totp && factors.passkeys === 0) {
      // The grace period starts the first time identity sees the policy apply (as on me/security).
      const graceStartedAt = await graceStart(userID, tenantID, true);
      due = securityStatusFrom({
        roles,
        policy,
        graceStartedAt,
        factors,
        backupCodesRemaining: null,
        // The stamp is the database's clock: never evaluate "before" it (a 0-day grace).
        now: new Date(Math.max(now.getTime(), graceStartedAt?.getTime() ?? 0)),
      }).enrolmentDue;
    }
  }
  if (!due) {
    if (notDue.size > 50_000) notDue.clear();
    notDue.set(key, now.getTime());
  }
  return due;
}

/** Test hook: forget the cached policies and answers. */
export function resetFactorEnforcement(): void {
  policies.clear();
  notDue.clear();
}
