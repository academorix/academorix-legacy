import { createHmac, randomBytes } from "node:crypto";

import { fromPublicId } from "@academorix/db";
import { errorCodeOf } from "@academorix/domain";
import { describe, expect, it } from "vitest";
import { identity } from "~encore/clients";

import { idem, testSlug } from "../../lib/testing";
import { resolveAuth } from "./auth";
import { normalizeBackupCode } from "./backup-code-rule";
import {
  consumeBackupCode,
  factorCodesLocked,
  issueBackupCodes,
  recordFactorFailure,
  unusedBackupCodes,
} from "./backup-codes";
import { getAuth } from "./better-auth";
import { db } from "./db";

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
    await identity.stepUp({ idempotencyKey: idem(), code }, { authData: a });
    const after = await resolveAuth({ authorization: `Bearer ${s.token}` });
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
  it("new codes need a second factor proved in the last few minutes", async () => {
    const who = await account("bcroute");
    await addPasskey(who.uuid);
    const old = await issueBackupCodes(who.uuid);
    const s = await plainSession(who.uuid);
    const refused = await call("generateBackupCodes", {}, s.headers);
    expect(refused.status).toBe(403);
    expect(await errorCode(refused)).toBe("SECOND_FACTOR_REQUIRED");
    // Prove a factor on the session (a backup code), then ask again.
    const a = await resolveAuth({ authorization: `Bearer ${s.token}` });
    await identity.stepUp({ idempotencyKey: idem(), code: old[0] ?? "" }, { authData: a });
    const made = await call("generateBackupCodes", {}, s.headers);
    expect(made.status).toBe(200);
    const fresh = stringsOf(fieldOf(await made.json(), "backupCodes"));
    expect(fresh).toHaveLength(10);
    expect(await consumeBackupCode(who.uuid, old[1] ?? "")).toBe(false);
    expect(await consumeBackupCode(who.uuid, fresh[0] ?? "")).toBe(true);
  });

  it("a code that was proved too long ago is not fresh enough", async () => {
    const who = await account("bcstale");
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

  it("enrolling an authenticator answers with ten new identity codes", async () => {
    const who = await account("bcenrol", true);
    const token = (await getAuth().api.signInEmail({ body: { email: who.email, password } })).token;
    const r = await call(
      "enableTwoFactor",
      { password },
      new Headers({ authorization: `Bearer ${token}` }),
    );
    expect(r.status).toBe(200);
    const codes = stringsOf(fieldOf(await r.json(), "backupCodes"));
    expect(codes).toHaveLength(10);
    expect(await unusedBackupCodes(who.uuid)).toBe(10);
    // Better Auth keeps no usable codes of its own.
    const stored = await db.queryRow<{ codes: string }>`
      SELECT "backupCodes" AS codes FROM "twoFactor" WHERE "userId" = ${who.uuid}`;
    for (const c of codes) expect(stored?.codes ?? "").not.toContain(c);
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
    const enable = await call(
      "enableTwoFactor",
      { password },
      new Headers({ authorization: `Bearer ${token}` }),
    );
    const codes = stringsOf(fieldOf(await enable.json(), "backupCodes"));
    await db.exec`UPDATE "user" SET "twoFactorEnabled" = true WHERE id = ${who.uuid}`;
    await db.exec`UPDATE "twoFactor" SET verified = true WHERE "userId" = ${who.uuid}`;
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

describe("step-up with each factor", () => {
  it("an authenticator code stamps totp; a wrong one counts on the shared lockout", async () => {
    const who = await account("sutotp", true);
    const token = (await getAuth().api.signInEmail({ body: { email: who.email, password } })).token;
    const headers = new Headers({ authorization: `Bearer ${token}` });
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
    await identity.stepUp({ idempotencyKey: idem(), code: totpNow(secret) }, { authData: a });
    expect((await resolveAuth({ authorization: `Bearer ${token}` })).secondFactor).toBe("totp");
    // A right code clears the count.
    const cleared = await db.queryRow<{ n: number | null }>`
      SELECT "failedVerificationCount" AS n FROM "twoFactor" WHERE "userId" = ${who.uuid}`;
    expect(cleared?.n ?? 0).toBe(0);
  });

  it("a passkey step-up offers this account's passkeys only; an account without one is told to use a code", async () => {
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
    expect(await identity.reportPasskeyFailure({ code: "SecurityError" }, { authData: a })).toEqual(
      { recorded: true },
    );
    await identity.reportPasskeyFailure({ code: "a message with a name in it" }, { authData: a });
    const rows = await db.queryAll<{ details: unknown }>`
      SELECT details FROM security_events
      WHERE actor_id = ${who.userId} AND action = 'passkey.ceremony_failed' ORDER BY at`;
    expect(rows.map((r) => fieldOf(r.details, "code"))).toEqual(["SecurityError", "other"]);
    expect(
      (await resolveAuth({ authorization: `Bearer ${s.token}` })).secondFactor ?? null,
    ).toBeNull();
  });
});
