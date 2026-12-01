import { createHash, createHmac, randomBytes } from "node:crypto";

import { fromPublicId } from "@academorix/db";
import { errorCodeOf } from "@academorix/domain";
import { describe, expect, it } from "vitest";
import { identity } from "~encore/clients";

import { idem, testSlug } from "../../../../../../platform/service-kit/testing";
import { resolveAuth } from "../services/auth.service";
import { normalizeBackupCode } from "../actions/backup-code-rule";
import {
  consumeBackupCode,
  factorCodesLocked,
  issueBackupCodes,
  recordFactorFailure,
  unusedBackupCodes,
} from "../actions/backup-codes";
import { getAuth } from "../services/better-auth.service";
import { db } from "../../../database/database";
import { devSentKinds } from "../services/mailer.service";
import { settleFactorOn } from "../actions/operator-recovery-store";

/*
 * ACA-2707: identity's own backup codes (backup-codes.ts, backup-codes-plugin.ts, step-up.ts).
 * Written for `encore test` (needs the identity database); not run on the build box.
 */

const password = randomBytes(18).toString("base64url");

const fieldOf = (v: unknown, k: string): unknown =>
  v !== null && typeof v === "object" ? Reflect.get(v, k) : undefined;
const stringsOf = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];

/** The coarse code and the stable code of a refusal ("ok" when it did not refuse). */
async function refusal(p: Promise<unknown>): Promise<{ code: string; stable: string | null }> {
  try {
    await p;
    return { code: "ok", stable: null };
  } catch (e) {
    const code = fieldOf(e, "code");
    return {
      code: typeof code === "string" ? code : String(e),
      stable: errorCodeOf(fieldOf(e, "details")) ?? null,
    };
  }
}

/** A Better Auth route called as a browser would: the answer as a Response. */
async function call(name: string, body: unknown, headers?: Headers): Promise<Response> {
  const route: unknown = Reflect.get(getAuth().api, name);
  if (typeof route !== "function") throw new Error(`no route ${name}`);
  try {
    const r: unknown = await route({ body, headers, asResponse: true });
    if (!(r instanceof Response)) throw new Error("not a Response");
    return r;
  } catch (e) {
    const status = fieldOf(e, "statusCode");
    if (typeof status !== "number") throw e;
    return new Response(JSON.stringify(fieldOf(e, "body") ?? {}), { status });
  }
}
const errorCode = async (r: Response) => fieldOf(await r.json(), "code");

async function account(label: string, withPassword = false) {
  const email = `${testSlug(label)}@example.test`;
  const u = await identity.createUser({
    email,
    name: "Bea Backup",
    password: withPassword ? password : null,
    givenName: "Bea",
    familyName: "Backup",
  });
  return { email, userId: u.userId, uuid: fromPublicId("user", u.userId) };
}

async function addPasskey(uuid: string) {
  await db.exec`INSERT INTO "passkey" (id, "publicKey", "userId", "credentialID", counter, "deviceType", "backedUp")
    VALUES (${`pk-${uuid}`}, ${"test-public-key"}, ${uuid}, ${`cred-${uuid}`}, 0, 'multiDevice', true)`;
}

/**
 * The member confirmed with the code emailed to them a moment ago (what `POST /identity/me/step-up`
 * stamps): an account's first factor needs it (ACA-2769 D1).
 */
async function emailConfirmed(token: string) {
  await db.exec`UPDATE session SET "secondFactor" = 'email_code', "secondFactorAt" = now()
    WHERE token = ${token}`;
}

async function plainSession(uuid: string) {
  const ctx = await getAuth().$context;
  const s = await ctx.internalAdapter.createSession(uuid);
  if (!s) throw new Error("no session");
  return { token: s.token, headers: new Headers({ authorization: `Bearer ${s.token}` }) };
}

describe("backup codes are stored hashed and work once", () => {
  it("issues ten codes; the table holds only keyed hashes", async () => {
    const who = await account("bcstore");
    const codes = await issueBackupCodes(who.uuid);
    expect(codes).toHaveLength(10);
    expect(await unusedBackupCodes(who.uuid)).toBe(10);
    const rows = await db.queryAll<{ code_hash: string }>`
      SELECT code_hash FROM backup_codes WHERE user_id = ${who.uuid}`;
    expect(rows).toHaveLength(10);
    for (const r of rows) {
      expect(r.code_hash).toMatch(/^[0-9a-f]{64}$/);
      for (const c of codes) {
        expect(r.code_hash).not.toContain(c);
        expect(r.code_hash).not.toContain(normalizeBackupCode(c) ?? "");
      }
    }
  });

  it("a code works once; a typed variant (case, spaces) is the same code", async () => {
    const who = await account("bconce");
    const [first = ""] = await issueBackupCodes(who.uuid);
    expect(await consumeBackupCode(who.uuid, ` ${first.toUpperCase()} `)).toBe(true);
    expect(await consumeBackupCode(who.uuid, first)).toBe(false);
    expect(await unusedBackupCodes(who.uuid)).toBe(9);
  });

  it("two requests with the same code at once: exactly one succeeds", async () => {
    const who = await account("bcrace");
    const [code = ""] = await issueBackupCodes(who.uuid);
    const results = await Promise.all(
      Array.from({ length: 6 }, () => consumeBackupCode(who.uuid, code)),
    );
    expect(results.filter(Boolean)).toHaveLength(1);
  });

  it("another account's code never works", async () => {
    const a = await account("bcmine");
    const b = await account("bctheirs");
    const [code = ""] = await issueBackupCodes(a.uuid);
    await issueBackupCodes(b.uuid);
    expect(await consumeBackupCode(b.uuid, code)).toBe(false);
    expect(await consumeBackupCode(a.uuid, code)).toBe(true);
  });

  it("making new codes forgets every earlier one", async () => {
    const who = await account("bcregen");
    const old = await issueBackupCodes(who.uuid);
    await issueBackupCodes(who.uuid);
    for (const c of old) expect(await consumeBackupCode(who.uuid, c)).toBe(false);
  });
});

describe("the shared lockout", () => {
  it("ten wrong codes lock an account without an authenticator (its own counter)", async () => {
    const who = await account("bclock");
    for (let i = 0; i < 9; i++) await recordFactorFailure(who.uuid);
    expect(await factorCodesLocked(who.uuid)).toBe(false);
    await recordFactorFailure(who.uuid);
    expect(await factorCodesLocked(who.uuid)).toBe(true);
  });

  it("an account with an authenticator counts on Better Auth's twoFactor row (shared with the sign-in's TOTP check)", async () => {
    const who = await account("bclocktotp");
    await db.exec`INSERT INTO "twoFactor" (id, secret, "backupCodes", "userId", verified)
      VALUES (${`tf-${who.uuid}`}, ${"sentinel-secret"}, ${"[]"}, ${who.uuid}, true)`;
    // Better Auth's own TOTP failures already counted nine.
    await db.exec`UPDATE "twoFactor" SET "failedVerificationCount" = 9 WHERE "userId" = ${who.uuid}`;
    await recordFactorFailure(who.uuid);
    const row = await db.queryRow<{ n: number; until: Date | null }>`
      SELECT "failedVerificationCount" AS n, "lockedUntil" AS until FROM "twoFactor"
      WHERE "userId" = ${who.uuid}`;
    expect(row?.n).toBe(10);
    expect(row?.until).not.toBeNull();
    expect(await factorCodesLocked(who.uuid)).toBe(true);
    const own = await db.queryRow<{ n: number }>`
      SELECT count(*)::int AS n FROM factor_lockouts WHERE user_id = ${who.uuid}`;
    expect(own?.n).toBe(0);
  });
});

describe("step-up with a backup code (POST /identity/me/step-up)", () => {
  it("a passkey-only account proves a backup code once; reuse is refused", async () => {
    const who = await account("bcstep");
    await addPasskey(who.uuid);
    const [code = ""] = await issueBackupCodes(who.uuid);
    const s = await plainSession(who.uuid);
    const a = await resolveAuth({ authorization: `Bearer ${s.token}` });
    expect(a.secondFactor ?? null).toBeNull();
    const r = await identity.stepUp({ idempotencyKey: idem(), code }, { authData: a });
    // The step-up replaced the session's token (ACA-2769).
    const after = await resolveAuth({ authorization: `Bearer ${r.sessionToken ?? s.token}` });
    expect(after.secondFactor).toBe("backup_code");
    const again = await refusal(identity.stepUp({ idempotencyKey: idem(), code }, { authData: a }));
    expect(again).toEqual({ code: "permission_denied", stable: "identity_step_up_bad_code" });
  });

  it("codes without an enrolled factor prove nothing", async () => {
    const who = await account("bcnofactor");
    const [code = ""] = await issueBackupCodes(who.uuid);
    const s = await plainSession(who.uuid);
    const a = await resolveAuth({ authorization: `Bearer ${s.token}` });
    const r = await refusal(identity.stepUp({ idempotencyKey: idem(), code }, { authData: a }));
    expect(r.code).toBe("failed_precondition");
    expect(await unusedBackupCodes(who.uuid)).toBe(10);
  });

  it("after ten wrong codes even a right one is refused until the lock ends", async () => {
    const who = await account("bcsteplock");
    await addPasskey(who.uuid);
    const [right = ""] = await issueBackupCodes(who.uuid);
    for (let i = 0; i < 10; i++) await recordFactorFailure(who.uuid);
    const s = await plainSession(who.uuid);
    const a = await resolveAuth({ authorization: `Bearer ${s.token}` });
    const r = await refusal(
      identity.stepUp({ idempotencyKey: idem(), code: right }, { authData: a }),
    );
    expect(r).toEqual({ code: "resource_exhausted", stable: "identity_factor_codes_locked" });
    // The code was not spent by the refused try.
    expect(await unusedBackupCodes(who.uuid)).toBe(10);
  });
});

describe("Better Auth's backup-code routes answer with identity's codes", () => {
  // A member WITH a password: an account with none reaches the two-factor routes only on the Ops
  // roster (SI-3, operator-sign-in.ts), which refuses a member before this plugin is asked.
  it("new codes need a second factor proved in the last few minutes", async () => {
    const who = await account("bcroute", true);
    await addPasskey(who.uuid);
    const old = await issueBackupCodes(who.uuid);
    const s = await plainSession(who.uuid);
    const refused = await call("generateBackupCodes", {}, s.headers);
    expect(refused.status).toBe(403);
    expect(await errorCode(refused)).toBe("SECOND_FACTOR_REQUIRED");
    // Prove a factor on the session (a backup code), then ask again.
    const a = await resolveAuth({ authorization: `Bearer ${s.token}` });
    const r = await identity.stepUp(
      { idempotencyKey: idem(), code: old[0] ?? "" },
      { authData: a },
    );
    // The step-up replaced the session's token (ACA-2769): the old one is no session any more.
    const made = await call(
      "generateBackupCodes",
      {},
      new Headers({ authorization: `Bearer ${r.sessionToken ?? s.token}` }),
    );
    expect(made.status).toBe(200);
    const fresh = stringsOf(fieldOf(await made.json(), "backupCodes"));
    expect(fresh).toHaveLength(10);
    expect(await consumeBackupCode(who.uuid, old[1] ?? "")).toBe(false);
    expect(await consumeBackupCode(who.uuid, fresh[0] ?? "")).toBe(true);
  });

  it("a code that was proved too long ago is not fresh enough", async () => {
    const who = await account("bcstale", true);
    await addPasskey(who.uuid);
    const s = await plainSession(who.uuid);
    await db.exec`UPDATE session SET "secondFactor" = 'passkey',
      "secondFactorAt" = now() - interval '11 minutes' WHERE token = ${s.token}`;
    const r = await call("generateBackupCodes", {}, s.headers);
    expect(r.status).toBe(403);
    expect(await errorCode(r)).toBe("SECOND_FACTOR_REQUIRED");
  });

  it("codes are never shown again", async () => {
    const who = await account("bcview");
    await expect(
      getAuth().api.viewBackupCodes({ body: { userId: who.uuid } }),
    ).rejects.toBeTruthy();
  });

  it("enrolling an authenticator answers with ten identity codes, usable once its first code turns it on", async () => {
    const who = await account("bcenrol", true);
    const token = (await getAuth().api.signInEmail({ body: { email: who.email, password } })).token;
    const headers = new Headers({ authorization: `Bearer ${token}` });
    await emailConfirmed(token);
    const r = await call("enableTwoFactor", { password }, headers);
    expect(r.status).toBe(200);
    const body: unknown = await r.json();
    const codes = stringsOf(fieldOf(body, "backupCodes"));
    expect(codes).toHaveLength(10);
    // Better Auth keeps no usable codes of its own.
    const stored = await db.queryRow<{ codes: string }>`
      SELECT "backupCodes" AS codes FROM "twoFactor" WHERE "userId" = ${who.uuid}`;
    for (const c of codes) expect(stored?.codes ?? "").not.toContain(c);
    // The set-up turned nothing on: the codes are pending (ACA-2707 D1).
    expect(await unusedBackupCodes(who.uuid)).toBe(0);
    // The first code turns the app on (Better Auth replaces the session); the codes become usable.
    const secret = new URL(String(fieldOf(body, "totpURI"))).searchParams.get("secret") ?? "";
    const verify = await call("verifyTOTP", { code: totpNow(secret) }, headers);
    expect(verify.status).toBe(200);
    expect(await unusedBackupCodes(who.uuid)).toBe(10);
    expect(await consumeBackupCode(who.uuid, codes[0] ?? "")).toBe(true);
    const issued = await db.queryAll<{ details: unknown }>`
      SELECT details FROM security_events
      WHERE actor_id = ${who.userId} AND action = 'backup_codes.issued'`;
    expect(issued.map((e) => fieldOf(e.details, "via"))).toEqual(["enrol_totp"]);
  });

  it("an authenticator set-up alone makes no usable code and keeps the saved ones (ACA-2707 D1, D3)", async () => {
    const who = await account("bcpending", true);
    await addPasskey(who.uuid);
    const saved = await issueBackupCodes(who.uuid);
    const token = (await getAuth().api.signInEmail({ body: { email: who.email, password } })).token;
    const headers = new Headers({ authorization: `Bearer ${token}` });
    // The session proved its passkey a minute ago (fresh), so it may start a set-up.
    await db.exec`UPDATE session SET "secondFactor" = 'passkey',
      "secondFactorAt" = now() - interval '1 minute' WHERE token = ${token}`;
    const first = await call("enableTwoFactor", { password }, headers);
    expect(first.status).toBe(200);
    const pending = stringsOf(fieldOf(await first.json(), "backupCodes"));
    expect(pending).toHaveLength(10);
    // Starting it again replaces only the pending set.
    const again = await call("enableTwoFactor", { password }, headers);
    expect(again.status).toBe(200);
    const againBody: unknown = await again.json();
    const latest = stringsOf(fieldOf(againBody, "backupCodes"));
    // A pending code proves nothing, on the step-up or anywhere else.
    const a = await resolveAuth({ authorization: `Bearer ${token}` });
    const refused = await refusal(
      identity.stepUp({ idempotencyKey: idem(), code: latest[0] ?? "" }, { authData: a }),
    );
    expect(refused.stable).toBe("identity_step_up_bad_code");
    expect(await consumeBackupCode(who.uuid, pending[0] ?? "")).toBe(false);
    // The saved codes are untouched and still work.
    expect(await unusedBackupCodes(who.uuid)).toBe(10);
    expect(await consumeBackupCode(who.uuid, saved[0] ?? "")).toBe(true);
    // The app's first code: the latest set becomes the account's codes, the saved ones go.
    const secret = new URL(String(fieldOf(againBody, "totpURI"))).searchParams.get("secret") ?? "";
    expect((await call("verifyTOTP", { code: totpNow(secret) }, headers)).status).toBe(200);
    expect(await unusedBackupCodes(who.uuid)).toBe(10);
    expect(await consumeBackupCode(who.uuid, saved[1] ?? "")).toBe(false);
    expect(await consumeBackupCode(who.uuid, pending[1] ?? "")).toBe(false);
    expect(await consumeBackupCode(who.uuid, latest[1] ?? "")).toBe(true);
  });

  it("a factor proved hours ago does not enrol another (so no codes are minted or wiped) (ACA-2707 D3)", async () => {
    const who = await account("bcstaleenrol", true);
    await addPasskey(who.uuid);
    await issueBackupCodes(who.uuid);
    const token = (await getAuth().api.signInEmail({ body: { email: who.email, password } })).token;
    const headers = new Headers({ authorization: `Bearer ${token}` });
    await db.exec`UPDATE session SET "secondFactor" = 'passkey',
      "secondFactorAt" = now() - interval '3 hours' WHERE token = ${token}`;
    for (const route of ["enableTwoFactor", "generatePasskeyRegistrationOptions"]) {
      const r = await call(route, { password }, headers);
      expect(r.status, route).toBe(403);
      expect(await errorCode(r), route).toBe("SECOND_FACTOR_REQUIRED");
    }
    const rows = await db.queryRow<{ n: number }>`
      SELECT count(*)::int AS n FROM backup_codes WHERE user_id = ${who.uuid}`;
    expect(rows?.n).toBe(10);
    expect(await unusedBackupCodes(who.uuid)).toBe(10);
  });

  it("an account that has a factor enrols another only from a session that proved one", async () => {
    const who = await account("bcenrolguard", true);
    await addPasskey(who.uuid);
    const token = (await getAuth().api.signInEmail({ body: { email: who.email, password } })).token;
    const headers = new Headers({ authorization: `Bearer ${token}` });
    for (const route of ["enableTwoFactor", "generatePasskeyRegistrationOptions"]) {
      const r = await call(route, { password }, headers);
      expect(r.status, route).toBe(403);
      expect(await errorCode(r), route).toBe("SECOND_FACTOR_REQUIRED");
    }
  });

  it("the sign-in's second step accepts an identity code once (and marks the session)", async () => {
    const who = await account("bcsignin", true);
    const token = (await getAuth().api.signInEmail({ body: { email: who.email, password } })).token;
    const headers = new Headers({ authorization: `Bearer ${token}` });
    await emailConfirmed(token);
    const enable = await call("enableTwoFactor", { password }, headers);
    const enabled: unknown = await enable.json();
    const codes = stringsOf(fieldOf(enabled, "backupCodes"));
    // Turn the app on with its first code, as the set-up page does (the codes become usable).
    const secret = new URL(String(fieldOf(enabled, "totpURI"))).searchParams.get("secret") ?? "";
    expect((await call("verifyTOTP", { code: totpNow(secret) }, headers)).status).toBe(200);
    const challenge = async () => {
      const step1 = await call("signInEmail", { email: who.email, password });
      const cookie = step1.headers
        .getSetCookie()
        .map((c) => c.split(";")[0])
        .join("; ");
      return new Headers({ cookie });
    };
    const ok = await call("verifyBackupCode", { code: codes[0] }, await challenge());
    expect(ok.status).toBe(200);
    const newToken = String(fieldOf(await ok.json(), "token"));
    const row = await db.queryRow<{ f: string | null }>`
      SELECT "secondFactor" AS f FROM session WHERE token = ${newToken}`;
    expect(row?.f).toBe("backup_code");
    const reused = await call("verifyBackupCode", { code: codes[0] }, await challenge());
    expect(reused.status).toBe(401);
    expect(await errorCode(reused)).toBe("INVALID_BACKUP_CODE");
  });
});

describe("the factor list (GET /identity/me/security)", () => {
  it("is not available before the first factor (no session)", async () => {
    const r = await refusal(identity.mySecurity());
    expect(r.code).toBe("unauthenticated");
  });

  it("after the email link: the enrolled factors and the codes left, from the server", async () => {
    const who = await account("bclist");
    await addPasskey(who.uuid);
    await issueBackupCodes(who.uuid);
    const s = await plainSession(who.uuid);
    const a = await resolveAuth({ authorization: `Bearer ${s.token}` });
    const me = await identity.mySecurity({ authData: a });
    expect(me).toMatchObject({ passkeys: 1, totp: false, backupCodesRemaining: 10 });
  });
});

/* ACA-2764: backup codes for every account with a second step. */

describe("backup codes for every account (ACA-2764)", () => {
  it("a passkey-only account gets ten codes when its passkey is turned on; mySecurity counts them", async () => {
    const who = await account("bcpkonly");
    await addPasskey(who.uuid);
    // What `/passkey/verify-registration`'s after-hook runs (backup-codes-plugin.ts).
    const settled = await settleFactorOn(who.uuid, "passkey");
    expect(settled?.codes).toHaveLength(10);
    expect(await unusedBackupCodes(who.uuid)).toBe(10);
    const s = await plainSession(who.uuid);
    const me = await identity.mySecurity({
      authData: await resolveAuth({ authorization: `Bearer ${s.token}` }),
    });
    expect(me).toMatchObject({
      passkeys: 1,
      totp: false,
      backupCodesRemaining: 10,
      backupCodesNeeded: false,
    });
    // A second passkey keeps the saved codes (it makes none while unused ones are left).
    await db.exec`INSERT INTO "passkey" (id, "publicKey", "userId", "credentialID", counter, "deviceType", "backedUp")
      VALUES (${`pk2-${who.uuid}`}, ${"test-public-key"}, ${who.uuid}, ${`cred2-${who.uuid}`}, 0, 'multiDevice', true)`;
    expect((await settleFactorOn(who.uuid, "passkey"))?.codes ?? null).toBeNull();
    for (const c of settled?.codes ?? []) expect(await consumeBackupCode(who.uuid, c)).toBe(true);
  });

  it("an account with a factor and no codes left is told to make new ones", async () => {
    const who = await account("bcneeded");
    await addPasskey(who.uuid);
    const s = await plainSession(who.uuid);
    const me = await identity.mySecurity({
      authData: await resolveAuth({ authorization: `Bearer ${s.token}` }),
    });
    expect(me).toMatchObject({ backupCodesRemaining: 0, backupCodesNeeded: true });
  });

  it("a reused code gets the same single refusal as a wrong one (step-up)", async () => {
    const who = await account("bcreuse");
    await addPasskey(who.uuid);
    const [code = ""] = await issueBackupCodes(who.uuid);
    const s = await plainSession(who.uuid);
    const a = await resolveAuth({ authorization: `Bearer ${s.token}` });
    await identity.stepUp({ idempotencyKey: idem(), code }, { authData: a });
    const reused = await refusal(
      identity.stepUp({ idempotencyKey: idem(), code }, { authData: a }),
    );
    const wrong = await refusal(
      identity.stepUp({ idempotencyKey: idem(), code: "zzzzz-zzzzz" }, { authData: a }),
    );
    expect(reused).toEqual(wrong);
    expect(reused.code).toBe("permission_denied");
  });

  it("a reused code gets the same single refusal as a wrong one (sign-in's second step)", async () => {
    const who = await account("bcreusesignin", true);
    const token = (await getAuth().api.signInEmail({ body: { email: who.email, password } })).token;
    const headers = new Headers({ authorization: `Bearer ${token}` });
    const enabled: unknown = await (await call("enableTwoFactor", { password }, headers)).json();
    const codes = stringsOf(fieldOf(enabled, "backupCodes"));
    const secret = new URL(String(fieldOf(enabled, "totpURI"))).searchParams.get("secret") ?? "";
    expect((await call("verifyTOTP", { code: totpNow(secret) }, headers)).status).toBe(200);
    const challenge = async () => {
      const step1 = await call("signInEmail", { email: who.email, password });
      const cookie = step1.headers
        .getSetCookie()
        .map((c) => c.split(";")[0])
        .join("; ");
      return new Headers({ cookie });
    };
    expect((await call("verifyBackupCode", { code: codes[0] }, await challenge())).status).toBe(
      200,
    );
    const reused = await call("verifyBackupCode", { code: codes[0] }, await challenge());
    const wrong = await call("verifyBackupCode", { code: "zzzzz-zzzzz" }, await challenge());
    expect(reused.status).toBe(wrong.status);
    expect(await reused.json()).toEqual(await wrong.json());
  });

  it("making new codes without a fresh factor is refused and keeps the old set", async () => {
    const who = await account("bcregenno");
    await addPasskey(who.uuid);
    const old = await issueBackupCodes(who.uuid);
    const s = await plainSession(who.uuid);
    const r = await call("generateBackupCodes", {}, s.headers);
    expect(r.status).toBe(403);
    expect(await errorCode(r)).toBe("SECOND_FACTOR_REQUIRED");
    expect(await unusedBackupCodes(who.uuid)).toBe(10);
    expect(await consumeBackupCode(who.uuid, old[0] ?? "")).toBe(true);
    expect(devSentKinds(who.email)).not.toContain("backup_codes_regenerated");
  });

  it("with a fresh factor the old set is void, the person is emailed and it is a security event", async () => {
    const who = await account("bcregenyes");
    await addPasskey(who.uuid);
    const old = await issueBackupCodes(who.uuid);
    const s = await plainSession(who.uuid);
    await db.exec`UPDATE session SET "secondFactor" = 'passkey', "secondFactorAt" = now()
      WHERE token = ${s.token}`;
    const made = await call("generateBackupCodes", {}, s.headers);
    expect(made.status).toBe(200);
    const fresh = stringsOf(fieldOf(await made.json(), "backupCodes"));
    expect(fresh).toHaveLength(10);
    for (const c of old) expect(await consumeBackupCode(who.uuid, c)).toBe(false);
    expect(await unusedBackupCodes(who.uuid)).toBe(10);
    expect(devSentKinds(who.email)).toContain("backup_codes_regenerated");
    const events = await db.queryAll<{ details: Record<string, unknown> }>`
      SELECT details FROM security_events
      WHERE actor_id = ${who.userId} AND action = 'backup_codes.regenerated'`;
    expect(events).toHaveLength(1);
    // Ids and a count only: never a code.
    const recorded = JSON.stringify(events[0]?.details ?? {});
    for (const c of fresh) expect(recorded).not.toContain(normalizeBackupCode(c) ?? c);
  });
});

describe("no backup code is stored in the clear (schema, ACA-2764)", () => {
  it("the table has only an id, the account, a keyed hash and bookkeeping columns", async () => {
    const cols = await db.queryAll<{ column_name: string; data_type: string }>`
      SELECT column_name, data_type FROM information_schema.columns
      WHERE table_name = 'backup_codes' ORDER BY column_name`;
    expect(cols.map((c) => c.column_name).sort()).toEqual(
      ["batch_id", "code_hash", "created_at", "id", "pending", "used_at", "user_id"].sort(),
    );
  });

  it("every stored value is a 64-hex keyed hash: not the code, not an unkeyed hash of it", async () => {
    const who = await account("bcschema");
    const codes = await issueBackupCodes(who.uuid);
    const rows = await db.queryAll<{ code_hash: string; batch_id: string; id: string }>`
      SELECT code_hash, batch_id::text, id::text FROM backup_codes WHERE user_id = ${who.uuid}`;
    expect(rows).toHaveLength(10);
    for (const r of rows) {
      expect(r.code_hash).toMatch(/^[0-9a-f]{64}$/);
      for (const c of codes) {
        const canonical = normalizeBackupCode(c) ?? "";
        for (const v of [r.code_hash, r.batch_id, r.id]) {
          expect(v).not.toContain(canonical);
          expect(v).not.toContain(c);
        }
        expect(r.code_hash).not.toBe(createHash("sha256").update(canonical).digest("hex"));
        expect(r.code_hash).not.toBe(createHash("sha256").update(c).digest("hex"));
      }
    }
    // Better Auth's own (reversible) store keeps none of ours.
    const ba = await db.queryRow<{ n: number }>`
      SELECT count(*)::int AS n FROM "twoFactor" WHERE "userId" = ${who.uuid}`;
    expect(ba?.n ?? 0).toBe(0);
  });
});

/** The six-digit code an authenticator shows now for a totpURI's base32 secret (RFC 6238). */
function totpNow(base32: string, at = Date.now()): string {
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

describe("an account's first factor (ACA-2769 D1)", () => {
  it("a session alone can neither start nor finish it; a fresh emailed code can", async () => {
    const who = await account("bcfirst", true);
    const token = (await getAuth().api.signInEmail({ body: { email: who.email, password } })).token;
    const headers = new Headers({ authorization: `Bearer ${token}` });
    // A stolen session (a password sign-in, a link, a trusted device) proves nothing now.
    for (const route of ["enableTwoFactor", "generatePasskeyRegistrationOptions"]) {
      const r = await call(route, { password }, headers);
      expect(r.status, route).toBe(403);
      expect(await errorCode(r), route).toBe("SECOND_FACTOR_REQUIRED");
    }
    // An emailed code confirmed past the fresh window does not count either.
    await db.exec`UPDATE session SET "secondFactor" = 'email_code',
      "secondFactorAt" = now() - interval '11 minutes' WHERE token = ${token}`;
    expect((await call("enableTwoFactor", { password }, headers)).status).toBe(403);
    // Confirmed a moment ago: the set-up starts ...
    await emailConfirmed(token);
    const enable = await call("enableTwoFactor", { password }, headers);
    expect(enable.status).toBe(200);
    const secret =
      new URL(String(fieldOf(await enable.json(), "totpURI"))).searchParams.get("secret") ?? "";
    // ... but a set-up planted that way cannot be finished once the proof is gone.
    await db.exec`UPDATE session SET "secondFactor" = NULL, "secondFactorAt" = NULL
      WHERE token = ${token}`;
    const refused = await call("verifyTOTP", { code: totpNow(secret) }, headers);
    expect(refused.status).toBe(403);
    expect(await errorCode(refused)).toBe("SECOND_FACTOR_REQUIRED");
    const off = await db.queryRow<{ on: boolean | null }>`
      SELECT "twoFactorEnabled" AS on FROM "user" WHERE id = ${who.uuid}`;
    expect(off?.on ?? false).toBe(false);
    // With a fresh emailed code the first code turns it on.
    await emailConfirmed(token);
    expect((await call("verifyTOTP", { code: totpNow(secret) }, headers)).status).toBe(200);
    const on = await db.queryRow<{ on: boolean | null }>`
      SELECT "twoFactorEnabled" AS on FROM "user" WHERE id = ${who.uuid}`;
    expect(on?.on).toBe(true);
  });

  it("an Impersonation Session never adds a first factor, even stamped", async () => {
    const who = await account("bcfirstims", true);
    const s = await plainSession(who.uuid);
    await db.exec`UPDATE session SET "secondFactor" = 'email_code', "secondFactorAt" = now(),
      "impersonationId" = ${`ims_${who.uuid}`} WHERE token = ${s.token}`;
    const r = await call("enableTwoFactor", { password }, s.headers);
    expect(r.status).toBe(403);
    expect(await errorCode(r)).toBe("SECOND_FACTOR_REQUIRED");
  });
});

describe("step-up with each factor", () => {
  it("an authenticator code stamps totp; a wrong one counts on the shared lockout", async () => {
    const who = await account("sutotp", true);
    const token = (await getAuth().api.signInEmail({ body: { email: who.email, password } })).token;
    const headers = new Headers({ authorization: `Bearer ${token}` });
    await emailConfirmed(token);
    const enable = await call("enableTwoFactor", { password }, headers);
    const uri = String(fieldOf(await enable.json(), "totpURI"));
    const secret = new URL(uri).searchParams.get("secret") ?? "";
    await db.exec`UPDATE "user" SET "twoFactorEnabled" = true WHERE id = ${who.uuid}`;
    await db.exec`UPDATE "twoFactor" SET verified = true WHERE "userId" = ${who.uuid}`;
    const a = await resolveAuth({ authorization: `Bearer ${token}` });
    const wrong = await refusal(
      identity.stepUp({ idempotencyKey: idem(), code: "000000" }, { authData: a }),
    );
    expect(wrong.stable).toBe("identity_step_up_bad_code");
    const counted = await db.queryRow<{ n: number | null }>`
      SELECT "failedVerificationCount" AS n FROM "twoFactor" WHERE "userId" = ${who.uuid}`;
    expect(counted?.n).toBe(1);
    const r = await identity.stepUp(
      { idempotencyKey: idem(), code: totpNow(secret) },
      { authData: a },
    );
    expect(
      (await resolveAuth({ authorization: `Bearer ${r.sessionToken ?? token}` })).secondFactor,
    ).toBe("totp");
    // A right code clears the count.
    const cleared = await db.queryRow<{ n: number | null }>`
      SELECT "failedVerificationCount" AS n FROM "twoFactor" WHERE "userId" = ${who.uuid}`;
    expect(cleared?.n ?? 0).toBe(0);
  });

  it("a passkey step-up offers this account's passkeys only; an account without one is refused with its own code", async () => {
    const who = await account("supasskey");
    await addPasskey(who.uuid);
    const s = await plainSession(who.uuid);
    const a = await resolveAuth({ authorization: `Bearer ${s.token}` });
    const { options } = await identity.passkeyStepUpOptions({ authData: a });
    expect((options.allowCredentials ?? []).map((c) => c.id)).toEqual([`cred-${who.uuid}`]);
    const none = await account("sunopasskey");
    const n = await plainSession(none.uuid);
    const b = await resolveAuth({ authorization: `Bearer ${n.token}` });
    expect((await refusal(identity.passkeyStepUpOptions({ authData: b }))).stable).toBe(
      "identity_step_up_no_passkey",
    );
  });

  it("a failed browser ceremony is reported by its error name only, and changes nothing", async () => {
    const who = await account("sureport");
    await addPasskey(who.uuid);
    const s = await plainSession(who.uuid);
    const a = await resolveAuth({ authorization: `Bearer ${s.token}` });
    // ACA-2765: the one value-free client report (`passkey.client_failed`).
    expect(
      await identity.reportPasskeyClientFailure(
        { ceremony: "step_up", name: "SecurityError", app: "ops" },
        { authData: a },
      ),
    ).toEqual({ recorded: true });
    await identity.reportPasskeyClientFailure(
      { ceremony: "step_up", name: "a message with a name in it", app: "ops" },
      { authData: a },
    );
    const rows = await db.queryAll<{ details: unknown }>`
      SELECT details FROM security_events
      WHERE actor_id = ${who.userId} AND action = 'passkey.client_failed' ORDER BY at`;
    expect(rows.map((r) => fieldOf(r.details, "name"))).toEqual(["SecurityError", "UnknownError"]);
    expect(
      (await resolveAuth({ authorization: `Bearer ${s.token}` })).secondFactor ?? null,
    ).toBeNull();
  });
});
