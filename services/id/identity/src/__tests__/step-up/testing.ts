/**
 * @file step-up/testing.ts
 * @description Purpose: one shared test helper (ACA-3565, CTO option (a), 3 Dec) that performs a
 * REAL "Confirm it's you" for a test caller through identity's own step-up endpoint, so identity's
 * ledger (`stepUpProofs`, step-up-claim.action.ts) holds a GENUINE proof and an always-asked act
 * (closing an academy, an ownership transfer, an API key) can claim it as it does in production.
 * Boundary: test-only (never imported by production code). It records no proof itself and turns
 * no policy off: the proof is made by `POST /identity/me/step-up` (`identity.stepUp`), which checks
 * the authenticator code with Better Auth and stamps the session (`stampSecondFactor`).
 * Runtime: `encore test` only (needs the identity database and cache). Used by identity's own
 * suites and its neighbours' (iam, tenancy, support), as `__tests__/testing.ts` is (a test helper
 * by its name, so only tests import it: .oxlintrc.jsonc).
 *
 *   const owner = await completeStepUp(A.owner);              // an authenticator code
 *   const owner = await completeStepUp(A.owner, { factor: "backup_code" });
 *   await tenancy.closeAcademy({ ... }, { authData: owner });
 *
 * What it does, the way identity's step-up suites do it (step_up/__tests__/step-up.test.ts,
 * identity/__tests__/backup-codes.test.ts "step-up with each factor"):
 *   1. The member's own session: the caller's when its AuthData carries a live one (a suite that
 *      signed in), else one per member per test process, made by Better Auth's own session store
 *      (as `plainSession` in backup-codes.test.ts) and kept for the next call (a person
 *      confirming again in the same sign-in).
 *   2. An authenticator app, once per member: the session is stamped as the step-up stamps it
 *      (the account's enrolment start asks a fresh proof, ACA-2769 D1), Better Auth's
 *      `/two-factor/enable` makes the secret and identity's pending backup codes, the app is turned
 *      on and its codes made usable as the console's verify step does, and the stamp is taken off
 *      again, so the session proves nothing until step 3.
 *   3. The real step-up: `identity.stepUp` with the code the app shows now (RFC 6238) or one of the
 *      member's backup codes. Its answer's `confirmedAt` is the stamp the returned AuthData carries.
 *
 * The returned AuthData is the caller's own (grants, tenant, name kept) with the real session's
 * handle (`sessionRef`) and the proved factor, so every assertion of the calling suite stays as it
 * was. Each call is a new confirmation ("Every time" acts spend one each). The per-member step-up
 * rate limit (5 in 15 minutes, `STEP_UP_LIMIT`) is cleared before each confirmation: a suite
 * confirms one member's acts more often than a person would, and the limit has its own tests.
 * Governing contract: services/platform/service-kit/step-up-policy.ts; Linear ACA-3565.
 */
import { createHmac } from "node:crypto";

import { fromPublicId } from "@academorix/db";
import { identity } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { rateLimitKey } from "#lib/rate-limit";
import { idem } from "#lib/testing";
import { signupAttempts } from "../../infra/cache";
import { db } from "../../infra/database";
import { activatePendingBackupCodes } from "../../modules/identity/actions/backup-codes";
import { openSessionRef, sealSessionRef } from "../../modules/identity/actions/session-ref";
import { getAuth } from "../../modules/identity/services/better-auth.service";
import { STEP_UP_LIMIT } from "../../modules/step_up/actions/step-up.action";

/** The factor the confirmation is made with (both strong: every always-asked act takes them). */
export type TestStepUpFactor = "totp" | "backup_code";

export interface CompleteStepUpOptions {
  /** An authenticator code (the default) or one of the member's backup codes. */
  factor?: TestStepUpFactor;
  /** The account's password, when it has one (Better Auth asks it to start an enrolment). */
  password?: string;
}

/** What this process knows about a member it confirmed before: their session and their app. */
interface Confirmer {
  sessionId: string;
  secret: string;
  backupCodes: string[];
}

const confirmers = new Map<string, Confirmer>();

const fieldOf = (v: unknown, k: string): unknown =>
  v !== null && typeof v === "object" ? Reflect.get(v, k) : undefined;

/** The six-digit code an authenticator shows now for a base32 secret (RFC 6238, SHA-1, 30 s). */
export function totpNow(base32: string, at = Date.now()): string {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = "";
  for (const ch of base32.replace(/=+$/, "").toUpperCase())
    bits += alphabet.indexOf(ch).toString(2).padStart(5, "0");
  const key = Buffer.from((bits.match(/.{8}/g) ?? []).map((byte) => Number.parseInt(byte, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(at / 30_000)));
  const mac = createHmac("sha1", key).update(counter).digest();
  const offset = (mac[mac.length - 1] ?? 0) & 0xf;
  const value = mac.readUInt32BE(offset) & 0x7fffffff;
  return String(value % 1_000_000).padStart(6, "0");
}

/** The caller's own live session (id and token), or null when its AuthData carries none. */
async function ownSessionOf(caller: AuthData): Promise<{ id: string; token: string } | null> {
  const own = openSessionRef(caller.sessionRef);
  if (!own) return null;
  return db.queryRow<{ id: string; token: string }>`
    SELECT id, token FROM session WHERE id = ${own}
      AND "userId" = ${fromPublicId("user", caller.userID)} AND "expiresAt" > now()`;
}

/** The member's session and authenticator app, made once per member (steps 1 and 2 above). */
async function confirmerOf(
  userID: string,
  own: { id: string; token: string } | null,
  password: string | undefined,
): Promise<Confirmer> {
  const known = confirmers.get(userID);
  if (known) return known;
  const uuid = fromPublicId("user", userID);
  const ctx = await getAuth().$context;
  const session = own ?? (await ctx.internalAdapter.createSession(uuid));
  if (!session) throw new Error("completeStepUp: Better Auth made no session");
  const enrolled = await db.queryRow<{ verified: boolean | null }>`
    SELECT verified FROM "twoFactor" WHERE "userId" = ${uuid}`;
  if (enrolled?.verified === true)
    throw new Error(
      "completeStepUp: this member turned an authenticator on outside the helper; its secret is unknown",
    );
  // The enrolment start asks a fresh proof (a strong one once the account has a factor):
  // stamped as the step-up stamps a session, and taken off again below.
  await db.exec`UPDATE session SET "secondFactor" = 'totp', "secondFactorAt" = now()
    WHERE id = ${session.id}`;
  const enabled: unknown = await getAuth().api.enableTwoFactor({
    headers: new Headers({ authorization: `Bearer ${session.token}` }),
    body: password === undefined ? {} : { password },
  });
  const uri = fieldOf(enabled, "totpURI");
  const secret = typeof uri === "string" ? (new URL(uri).searchParams.get("secret") ?? "") : "";
  const codes = fieldOf(enabled, "backupCodes");
  const backupCodes = Array.isArray(codes)
    ? codes.filter((c): c is string => typeof c === "string")
    : [];
  if (!secret) throw new Error("completeStepUp: the enrolment gave no authenticator secret");
  // Turned on as the console's verify step does (this session stays the same).
  await db.exec`UPDATE "user" SET "twoFactorEnabled" = true WHERE id = ${uuid}`;
  await db.exec`UPDATE "twoFactor" SET verified = true WHERE "userId" = ${uuid}`;
  await activatePendingBackupCodes(uuid);
  await db.exec`UPDATE session SET "secondFactor" = NULL, "secondFactorAt" = NULL
    WHERE id = ${session.id}`;
  const made: Confirmer = { sessionId: session.id, secret, backupCodes };
  confirmers.set(userID, made);
  return made;
}

/** The member's kept session, made again when it ended (a sign-out, a deletion, its expiry). */
async function keptSessionOf(userID: string, me: Confirmer): Promise<string> {
  const uuid = fromPublicId("user", userID);
  const live = await db.queryRow<{ id: string }>`
    SELECT id FROM session WHERE id = ${me.sessionId} AND "userId" = ${uuid}
      AND "expiresAt" > now()`;
  if (live) return me.sessionId;
  const made = await (await getAuth().$context).internalAdapter.createSession(uuid);
  if (!made) throw new Error("completeStepUp: Better Auth made no session");
  me.sessionId = made.id;
  return made.id;
}

/** A confirmation's outcome: the caller as now proved, and the session's new token if it rotated. */
export interface CompletedStepUp {
  auth: AuthData;
  /** The step-up replaces the session's token (session-rotation.ts); null when it did not. */
  sessionToken: string | null;
}

/**
 * A real "Confirm it's you" for `caller` (step 3 above), on the caller's own signed-in session when
 * it carries one, else on the member's session this helper keeps. Throws whatever the step-up
 * refuses. A suite that holds the session's token takes the new one from `sessionToken`.
 */
export async function confirmStepUp(
  caller: AuthData,
  opts: CompleteStepUpOptions = {},
): Promise<CompletedStepUp> {
  if (!caller.userID) throw new Error("completeStepUp: the caller is no member");
  const factor = opts.factor ?? "totp";
  const own = await ownSessionOf(caller);
  const me = await confirmerOf(caller.userID, own, opts.password);
  const code = factor === "totp" ? totpNow(me.secret) : me.backupCodes.shift();
  if (!code) throw new Error("completeStepUp: the member has no backup code left");
  await signupAttempts.delete(rateLimitKey(STEP_UP_LIMIT, caller.userID)).catch(() => undefined);
  const onSession: AuthData = {
    ...caller,
    sessionRef: sealSessionRef(own?.id ?? (await keptSessionOf(caller.userID, me))),
    secondFactor: null,
    secondFactorAt: null,
  };
  const proved = await identity.stepUp({ idempotencyKey: idem(), code }, { authData: onSession });
  return {
    auth: { ...onSession, secondFactor: factor, secondFactorAt: proved.confirmedAt },
    sessionToken: proved.sessionToken ?? null,
  };
}

/** `confirmStepUp`'s AuthData: the caller, now proved, on a session the ledger holds a proof for. */
export async function completeStepUp(
  caller: AuthData,
  opts: CompleteStepUpOptions = {},
): Promise<AuthData> {
  return (await confirmStepUp(caller, opts)).auth;
}
