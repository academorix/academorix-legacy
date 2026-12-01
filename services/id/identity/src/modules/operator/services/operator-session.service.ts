import { appMeta } from "encore.dev";
import { warn } from "encore.dev/log";
import { settings } from "~encore/clients";

import type { OperatorSessionInfo } from "#lib/auth-data";
import { operatorSessionLocks, operatorSessionMarks } from "../../../infra/cache";
import { db } from "../../../infra/database";
import { factorCount, operatorEnrolmentComplete } from "../../identity/actions/backup-code-rule";
import {
  boundedInt,
  operatorSessionState,
  type OperatorSessionPolicy,
} from "../functions/operator-session-rule.function";

/*
 * The operator session policy, enforced by the authHandler (auth.ts) for a roster member's own
 * session — never an API key or an Impersonation Session, which carry no operator authority at
 * all. The rule is operator-session-rule.ts; this file holds its inputs:
 *
 *   policy   platform-scope settings `support.operator.sessionMaxAgeHours` (1–24, default 12)
 *            and `support.operator.idleMinutes` (5–120, default 30), read through the Settings
 *            Service and kept in-process for 60 s. A value outside the bounds, or a Settings
 *            Service that can't answer, reads as the last known policy, else the defaults — so
 *            the policy can never be switched off.
 *   marks    per session, in the cluster cache: `seenAt` (the last request made while unlocked,
 *            rewritten at most every 15 s) and, under its own key, `lockedAt` (set by POST
 *            /identity/me/operator-session/lock when the Ops app's own idle timer fires, so a
 *            tab that keeps polling doesn't keep itself alive). A cache that can't be read
 *            reads as locked.
 *   factor   whether the account still HAS a second factor (60 s in-process): an operator who
 *            turns two-step off and removes their passkeys loses operator authority on this
 *            session within that minute, not at the next sign-in. ACA-2764: and whether its
 *            enrolment is complete (two factors plus unused backup codes); until it is, the
 *            session's operator state is `enrol` (auth.ts) and Ops asks for what is missing.
 *
 * The session itself is untouched: the account's member use (its own profile, its academies)
 * keeps the member session lifetime. Only `AuthData.operatorSession` changes, and with it
 * platform/service-kit/support-access.ts `operatorFactorSatisfied`.
 */

/** The defaults and safe bounds; the same numbers as `support/settings.ts` OPERATOR_SESSION_BOUNDS. */
export const OPERATOR_SESSION_DEFAULTS = {
  maxAgeHours: { default: 12, min: 1, max: 24 },
  idleMinutes: { default: 30, min: 5, max: 120 },
} as const;

const KEYS = {
  maxAgeHours: "support.operator.sessionMaxAgeHours",
  idleMinutes: "support.operator.idleMinutes",
} as const;

const POLICY_TTL_MS = 60_000;
const SEEN_WRITE_EVERY_MS = 15_000;
const FACTOR_TTL_MS = 60_000;

interface PolicyValues {
  maxAgeHours: number;
  idleMinutes: number;
}

let policyCache: { at: number; values: PolicyValues } | null = null;
let policyForTest: PolicyValues | null = null;

/** Test seam (`encore test` only): pin the policy, or `null` to read the settings again. */
export function operatorSessionPolicyForTest(v: PolicyValues | null): void {
  policyForTest = v;
  policyCache = null;
}

/** The policy in force (60 s in-process; last known, else the defaults, when settings can't answer). */
export async function operatorSessionPolicy(now = Date.now()): Promise<PolicyValues> {
  if (policyForTest) return policyForTest;
  if (policyCache && now - policyCache.at < POLICY_TTL_MS) return policyCache.values;
  let values: PolicyValues;
  try {
    const r = await settings.platformValues({ keys: Object.values(KEYS) });
    values = {
      maxAgeHours: boundedInt(r.values[KEYS.maxAgeHours], OPERATOR_SESSION_DEFAULTS.maxAgeHours),
      idleMinutes: boundedInt(r.values[KEYS.idleMinutes], OPERATOR_SESSION_DEFAULTS.idleMinutes),
    };
  } catch (e) {
    warn("operator session policy unavailable; last known values or the defaults apply", {
      error: e instanceof Error ? e.message : String(e),
    });
    values = policyCache?.values ?? {
      maxAgeHours: OPERATOR_SESSION_DEFAULTS.maxAgeHours.default,
      idleMinutes: OPERATOR_SESSION_DEFAULTS.idleMinutes.default,
    };
  }
  policyCache = { at: now, values };
  return values;
}

const toPolicy = (v: PolicyValues): OperatorSessionPolicy => ({
  maxAgeMs: v.maxAgeHours * 3_600_000,
  idleMs: v.idleMinutes * 60_000,
});

const ms = (v: Date | string | null | undefined): number | null => {
  if (!v) return null;
  const t = new Date(v).getTime();
  return Number.isFinite(t) ? t : null;
};

async function marksOf(
  sessionId: string,
  now: number,
): Promise<{ seenAt: number | null; lockedAt: number | null }> {
  try {
    const [seen, lock] = await Promise.all([
      operatorSessionMarks.get({ session: sessionId }),
      operatorSessionLocks.get({ session: sessionId }),
    ]);
    return { seenAt: seen?.seenAt ?? null, lockedAt: lock?.lockedAt ?? null };
  } catch (e) {
    // The cache can't say whether this session was locked or is in use: read it as locked (fail
    // closed). A second factor proved later cannot lift it either, until the cache answers again.
    warn("operator session marks unreadable; the session reads as locked", {
      error: e instanceof Error ? e.message : String(e),
    });
    return { seenAt: null, lockedAt: now };
  }
}

async function writeSeen(sessionId: string, seenAt: number): Promise<void> {
  try {
    await operatorSessionMarks.set({ session: sessionId }, { seenAt });
  } catch (e) {
    warn("operator session activity mark not written", {
      error: e instanceof Error ? e.message : String(e),
    });
  }
}

export interface OperatorSessionInput {
  sessionId: string | null;
  /** From the session row; a JWT carries none, so it is read from the row by its `sid`. */
  createdAt: Date | string | null | undefined;
  secondFactorAt: Date | string | null | undefined;
}

/**
 * Where a roster member's session stands, and — while it is active — one more mark that it was
 * used. Called once per request by the authHandler, for operators only.
 */
export async function operatorSessionInfo(
  s: OperatorSessionInput,
  now = Date.now(),
): Promise<OperatorSessionInfo> {
  const values = await operatorSessionPolicy(now);
  const policy = toPolicy(values);
  let createdAt = ms(s.createdAt);
  let secondFactorAt = ms(s.secondFactorAt);
  if (s.sessionId && createdAt === null) {
    // A JWT: its claims carry the session id only. No row (signed out, expired) = no authority.
    const row = await db.queryRow<{ createdAt: Date; secondFactorAt: Date | null }>`
      SELECT "createdAt", "secondFactorAt" FROM session
      WHERE id = ${s.sessionId} AND "expiresAt" > now()`;
    createdAt = ms(row?.createdAt);
    secondFactorAt = secondFactorAt ?? ms(row?.secondFactorAt);
  }
  const expiresAt = new Date((createdAt ?? now) + policy.maxAgeMs).toISOString();
  const info = (state: string): OperatorSessionInfo => ({
    state,
    expiresAt,
    idleMinutes: values.idleMinutes,
  });
  if (!s.sessionId || createdAt === null) return info("expired");
  const marks = await marksOf(s.sessionId, now);
  const state = operatorSessionState({ createdAt, secondFactorAt, ...marks }, policy, now);
  if (state !== "active") return info(state);
  // Note the use (at most every 15 s). Only the activity mark is written: a lock is its own key,
  // so a lock set meanwhile is never overwritten, and an unlocking factor needs no write.
  if (marks.seenAt === null || now - marks.seenAt > SEEN_WRITE_EVERY_MS)
    await writeSeen(s.sessionId, now);
  return info("active");
}

/** Lock a session's operator authority now (the Ops app's idle timer, or "Lock" in its menu). */
export async function lockOperatorSession(sessionId: string, now = Date.now()): Promise<void> {
  // Must reach the cache: a lock that silently didn't happen would be worse than an error.
  await operatorSessionLocks.set({ session: sessionId }, { lockedAt: now });
}

/** Test seam: forget a session's marks and the in-process caches. */
export async function forgetOperatorSession(sessionId?: string): Promise<void> {
  policyCache = null;
  factorCache.clear();
  if (sessionId)
    await Promise.all([
      operatorSessionMarks.delete({ session: sessionId }).catch(() => undefined),
      operatorSessionLocks.delete({ session: sessionId }).catch(() => undefined),
    ]);
}

/** What the account's second step looks like to the operator gate (ACA-2764). */
export interface OperatorEnrolment {
  /** It has at least one second factor (two-step on, or a passkey). */
  factor: boolean;
  /**
   * Enrolment is finished: two factors (a passkey and the app, or two passkeys) and unused backup
   * codes (backup-code-rule.ts `operatorEnrolmentComplete`). Without it operator authority is
   * withheld (`enrol`, auth.ts) while the session still works for adding what is missing.
   */
  complete: boolean;
}

const NOT_ENROLLED: OperatorEnrolment = { factor: false, complete: false };
const factorCache = new Map<string, { at: number; enrolment: OperatorEnrolment }>();

/**
 * The account's second-step state for the operator gate. Only a COMPLETE answer is kept (60 s
 * in-process), so removing a factor or spending the last code ends operator authority on every
 * open session within a minute, and finishing enrolment opens Ops on the very next request (an
 * incomplete answer is never cached; the enrolment routes also forget the account's entry,
 * `forgetOperatorEnrolment`). A database error reads as "not enrolled" (fail closed).
 */
export async function operatorEnrolmentOf(
  userUuid: string,
  now = Date.now(),
): Promise<OperatorEnrolment> {
  // `encore run` only: POST /dev/sign-in mints a session that counts as a factor sign-in for an
  // account with none enrolled (dev-sign-in.ts), so the local operator gate can be exercised.
  const env = appMeta().environment;
  if (env.cloud === "local" && env.type === "development") return { factor: true, complete: true };
  const hit = factorCache.get(userUuid);
  if (hit && now - hit.at < FACTOR_TTL_MS) return hit.enrolment;
  let enrolment = NOT_ENROLLED;
  try {
    const row = await db.queryRow<{ passkeys: number; totp: boolean | null; codes: number }>`
      SELECT (SELECT count(*)::int FROM passkey WHERE "userId" = ${userUuid}) AS passkeys,
             (SELECT "twoFactorEnabled" FROM "user" WHERE id = ${userUuid}) AS totp,
             (SELECT count(*)::int FROM backup_codes
               WHERE user_id = ${userUuid} AND used_at IS NULL AND NOT pending) AS codes`;
    const counts = {
      passkeys: row?.passkeys ?? 0,
      totp: row?.totp === true,
      codes: row?.codes ?? 0,
    };
    enrolment = {
      factor: factorCount(counts) > 0,
      complete: operatorEnrolmentComplete(counts),
    };
  } catch (e) {
    warn("operator factor check failed; treating the account as having no second factor", {
      error: e instanceof Error ? e.message : String(e),
    });
  }
  if (enrolment.complete) {
    if (factorCache.size > 5_000) factorCache.clear();
    factorCache.set(userUuid, { at: now, enrolment });
  } else factorCache.delete(userUuid);
  return enrolment;
}

/** Forget this process's answer for one account (a factor or the codes just changed). */
export function forgetOperatorEnrolment(userUuid: string): void {
  factorCache.delete(userUuid);
}
