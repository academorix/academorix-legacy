import { createHash, createHmac, randomBytes } from "node:crypto";

import { fromPublicId } from "@academorix/db";
import { describe, expect, it } from "vitest";
import { identity } from "~encore/clients";

import { idem, testSlug } from "../../lib/testing";
import { resolveAuth } from "./auth";
import { getAuth } from "./better-auth";
import { db } from "./db";
import { devOutboxEntry } from "./mailer";
import { accountHasFactor } from "./member-factor-guard";
import { SECOND_FACTOR_REQUIRED } from "./member-factor-rule";
import { sessionTokenSignature } from "./operator-sign-in";
import { STEP_UP_NO_FACTOR } from "./step-up";

/*
 * ACA-2437: once a member's account has a second factor (a passkey, or two-step verification),
 * adding or removing a passkey and turning on, off, reading or re-keying the authenticator need a
 * session that proved a factor. A session from an emailed link or a password sign-in on a trusted
 * device is refused with SECOND_FACTOR_REQUIRED until "Confirm it's you" (POST
 * /identity/me/step-up, or a passkey sign-in). An account with no factor still enrols its first.
 */

// A throwaway credential minted per run — never a fixed value in a file.
const password = randomBytes(18).toString("base64url");
const sha = (v: string) => createHash("sha256").update(v).digest("base64url");

type Api = Record<string, (input: unknown) => Promise<unknown>>;
const api = () => getAuth().api as unknown as Api;
/**
 * Call a Better Auth route as a browser or the app would; the answer as a Response. Better Auth 1.7 throws its
 * APIError for a refusal even with `asResponse`, so the refusal is read as the answer it would be over HTTP.
 */
const call = async (name: string, body: unknown, headers: Headers): Promise<Response> => {
  try {
    return (await api()[name]!({ body, headers, asResponse: true })) as Response;
  } catch (e) {
    const err = e as { statusCode?: number; body?: unknown };
    if (typeof err.statusCode !== "number") throw e;
    return new Response(JSON.stringify(err.body ?? {}), { status: err.statusCode });
  }
};
const errorCode = async (r: Response) =>
  ((await r.clone().json()) as { code?: string } | null)?.code;
const cookiesOf = (r: Response) =>
  r.headers
    .getSetCookie()
    .map((c) => c.split(";")[0])
    .join("; ");
/** The session token a sign-in answer set (the cookie value before its signature). */
const tokenOf = (r: Response): string | null => {
  const c = r.headers.getSetCookie().find((x) => /session_token=/.test(x));
  const v = c?.split(";")[0]?.split("=").slice(1).join("=");
  return v ? decodeURIComponent(v).split(".")[0]! : null;
};
const bearer = (token: string) => new Headers({ authorization: `Bearer ${token}` });

/** The six-digit code an authenticator app shows now for the base32 `secret` of a totpURI (RFC 6238). */
function totpNow(base32: string, at = Date.now()): string {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = "";
  for (const ch of base32.replace(/=+$/, "").toUpperCase())
    bits += alphabet.indexOf(ch).toString(2).padStart(5, "0");
  const key = Buffer.from((bits.match(/.{8}/g) ?? []).map((byte) => Number.parseInt(byte, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(at / 30_000)));
  const mac = createHmac("sha1", key).update(counter).digest();
  const offset = mac[mac.length - 1]! & 0xf;
  const value = mac.readUInt32BE(offset) & 0x7fffffff;
  return String(value % 1_000_000).padStart(6, "0");
}

async function member(label: string, withPassword: boolean) {
  const email = `${testSlug(label)}@example.test`;
  const u = await identity.createUser({
    email,
    name: "Mona Member",
    password: withPassword ? password : null,
    givenName: "Mona",
    familyName: "Member",
  });
  return { email, userId: u.userId, uuid: fromPublicId("user", u.userId) };
}

/** A passkey on the account (the row a registration stores; the key itself is never used here). */
async function addPasskeyRow(uuid: string): Promise<string> {
  const id = `pk-${randomBytes(6).toString("hex")}`;
  await db.exec`INSERT INTO "passkey" (id, "publicKey", "userId", "credentialID", counter, "deviceType", "backedUp")
    VALUES (${id}, ${"sentinel-key-never-printed"}, ${uuid}, ${`cred-${id}`}, 0, 'singleDevice', false)`;
  return id;
}
const passkeys = async (uuid: string) =>
  (
    await db.queryRow<{
      n: number;
    }>`SELECT count(*)::int AS n FROM passkey WHERE "userId" = ${uuid}`
  )?.n ?? 0;
const totpOn = async (uuid: string) =>
  (
    await db.queryRow<{
      on: boolean | null;
    }>`SELECT "twoFactorEnabled" AS on FROM "user" WHERE id = ${uuid}`
  )?.on === true;
const factorOf = async (token: string) =>
  (
    await db.queryRow<{
      f: string | null;
    }>`SELECT "secondFactor" AS f FROM session WHERE token = ${token}`
  )?.f ?? null;

/** Sign in by an emailed link, as the member would: the session token it made (no second factor). */
async function emailedLinkSession(who: { email: string; uuid: string }): Promise<string> {
  await getAuth().api.signInMagicLink({ body: { email: who.email }, headers: new Headers() });
  const url = devOutboxEntry(who.email)?.url;
  expect(url, "a magic link was sent").toBeTruthy();
  const token = new URL(url!).searchParams.get("token")!;
  await getAuth()
    .api.magicLinkVerify({ query: { token }, headers: new Headers() })
    .catch(() => null); // a redirect answer is thrown; the session is made before it
  const row = await db.queryRow<{ token: string }>`
    SELECT token FROM session WHERE "userId" = ${who.uuid} ORDER BY "createdAt" DESC LIMIT 1`;
  expect(row).toBeTruthy();
  expect(await factorOf(row!.token)).toBeNull();
  return row!.token;
}

/** What a passkey sign-in leaves on its session (second-factor.ts stamps it at create; WebAuthn is not run here). */
const markSignedInWithPasskey = (token: string) =>
  db.exec`UPDATE session SET "secondFactor" = 'passkey', "secondFactorAt" = now() WHERE token = ${token}`;

/** Every guarded route, as the console and app call them. */
const ROUTES = (pw: string | undefined, passkeyId: string) =>
  [
    ["generatePasskeyRegistrationOptions", undefined],
    ["verifyPasskeyRegistration", { response: {} }],
    ["deletePasskey", { id: passkeyId }],
    ["enableTwoFactor", pw ? { password: pw } : {}],
    ["disableTwoFactor", pw ? { password: pw } : {}],
    ["generateBackupCodes", pw ? { password: pw } : {}],
    ["getTOTPURI", pw ? { password: pw } : {}],
  ] as const;

async function expectRefused(name: string, body: unknown, headers: Headers) {
  const r = await call(name, body, headers);
  expect(r.status, name).toBe(403);
  expect(await errorCode(r), name).toBe(SECOND_FACTOR_REQUIRED);
}
async function expectNotRefused(name: string, body: unknown, headers: Headers) {
  const r = await call(name, body, headers);
  expect(await errorCode(r), name).not.toBe(SECOND_FACTOR_REQUIRED);
  return r;
}

describe("member factor guard (ACA-2437)", () => {
  it("a password + authenticator member on a session with no factor is refused every route, then allowed after step-up", async () => {
    const m = await member("mfg-totp", true);
    // A password sign-in before two-step was on: the same kind of session as a password sign-in on a trusted
    // device, or after a password reset done from the inbox alone.
    const signedIn = await call("signInEmail", { email: m.email, password }, new Headers());
    expect(signedIn.status).toBe(200);
    const token = tokenOf(signedIn)!;
    const cookie = new Headers({ cookie: cookiesOf(signedIn) });
    // No factor yet: the first one may be enrolled from this session.
    const enable = await call("enableTwoFactor", { password }, cookie);
    expect(enable.status).toBe(200);
    const secret = new URL(((await enable.json()) as { totpURI: string }).totpURI).searchParams.get(
      "secret",
    )!;
    // Finish the enrolment as the console's verify step would, keeping THIS session without a factor.
    await db.exec`UPDATE "user" SET "twoFactorEnabled" = true WHERE id = ${m.uuid}`;
    await db.exec`UPDATE "twoFactor" SET verified = true WHERE "userId" = ${m.uuid}`;
    const pk = await addPasskeyRow(m.uuid);
    expect(await accountHasFactor(m.uuid)).toBe(true);
    expect(await factorOf(token)).toBeNull();

    for (const [name, body] of ROUTES(password, pk)) await expectRefused(name, body, cookie);
    // Nothing changed: the passkey is there, two-step is on, the secret is the same.
    expect(await passkeys(m.uuid)).toBe(1);
    expect(await totpOn(m.uuid)).toBe(true);

    // "Confirm it's you": an authenticator code stamps this session in place.
    const authData = await resolveAuth({ authorization: `Bearer ${token}` });
    await identity.stepUp({ idempotencyKey: idem(), code: totpNow(secret) }, { authData });
    expect(await factorOf(token)).toBe("totp");

    const uri = await expectNotRefused("getTOTPURI", { password }, cookie);
    expect(uri.status).toBe(200);
    const codes = await expectNotRefused("generateBackupCodes", { password }, cookie);
    expect(codes.status).toBe(200);
    const options = await expectNotRefused("generatePasskeyRegistrationOptions", undefined, cookie);
    expect(options.status).toBe(200);
    // No real WebAuthn response: the library itself refuses it, not the guard.
    await expectNotRefused("verifyPasskeyRegistration", { response: {} }, cookie);
    const removed = await expectNotRefused("deletePasskey", { id: pk }, cookie);
    expect(removed.status).toBe(200);
    expect(await passkeys(m.uuid)).toBe(0);
    const off = await expectNotRefused("disableTwoFactor", { password }, cookie);
    expect(off.status).toBe(200);
    expect(await totpOn(m.uuid)).toBe(false);
  });

  it("a passkey-only member after an emailed link cannot add or remove a passkey, nor turn on an authenticator", async () => {
    const m = await member("mfg-pk", false);
    const pk = await addPasskeyRow(m.uuid);
    const token = await emailedLinkSession(m);
    const headers = bearer(token);

    for (const [name, body] of ROUTES(undefined, pk)) await expectRefused(name, body, headers);
    expect(await passkeys(m.uuid)).toBe(1);
    expect(await totpOn(m.uuid)).toBe(false);
    // Step-up by code is not open to a member without an authenticator: they sign in again with the passkey.
    const authData = await resolveAuth({ authorization: `Bearer ${token}` });
    await expect(
      identity.stepUp({ idempotencyKey: idem(), code: "123456" }, { authData }),
    ).rejects.toMatchObject({ code: "failed_precondition", message: STEP_UP_NO_FACTOR });

    await markSignedInWithPasskey(token);
    const options = await expectNotRefused(
      "generatePasskeyRegistrationOptions",
      undefined,
      headers,
    );
    expect(options.status).toBe(200);
    const removed = await expectNotRefused("deletePasskey", { id: pk }, headers);
    expect(removed.status).toBe(200);
    expect(await passkeys(m.uuid)).toBe(0);
  });

  it("a member with both a password and a passkey: a password sign-in is refused, a passkey sign-in is not", async () => {
    const m = await member("mfg-pwpk", true);
    const pk = await addPasskeyRow(m.uuid);
    // No authenticator, so the password alone signs in (no two-factor challenge): no factor proved.
    const signedIn = await call("signInEmail", { email: m.email, password }, new Headers());
    expect(signedIn.status).toBe(200);
    const token = tokenOf(signedIn)!;
    const cookie = new Headers({ cookie: cookiesOf(signedIn) });
    expect(await factorOf(token)).toBeNull();

    for (const [name, body] of ROUTES(password, pk)) await expectRefused(name, body, cookie);
    expect(await passkeys(m.uuid)).toBe(1);

    await markSignedInWithPasskey(token);
    const enable = await expectNotRefused("enableTwoFactor", { password }, cookie);
    expect(enable.status).toBe(200);
    const removed = await expectNotRefused("deletePasskey", { id: pk }, cookie);
    expect(removed.status).toBe(200);
    expect(await passkeys(m.uuid)).toBe(0);
  });

  it("a member with no factor may add a first passkey or authenticator from an emailed-link session", async () => {
    const m = await member("mfg-none", false);
    expect(await accountHasFactor(m.uuid)).toBe(false);
    const headers = bearer(await emailedLinkSession(m));
    const options = await expectNotRefused(
      "generatePasskeyRegistrationOptions",
      undefined,
      headers,
    );
    expect(options.status).toBe(200);
    await expectNotRefused("verifyPasskeyRegistration", { response: {} }, headers);
    // Passwordless: two-step verification can be turned on without a password (allowPasswordless).
    const enable = await expectNotRefused("enableTwoFactor", {}, headers);
    expect(enable.status).toBe(200);
    // Mid-enrolment (not yet confirmed with a code) the account still has no factor: the setup screen reads the URI.
    expect(await totpOn(m.uuid)).toBe(false);
    const uri = await expectNotRefused("getTOTPURI", {}, headers);
    expect(uri.status).toBe(200);
    // ...and confirm it with a code from the same session: still the first factor.
    const secret = new URL(((await uri.json()) as { totpURI: string }).totpURI).searchParams.get(
      "secret",
    )!;
    const confirmed = await expectNotRefused("verifyTOTP", { code: totpNow(secret) }, headers);
    expect(confirmed.status).toBe(200);
    expect(await totpOn(m.uuid)).toBe(true);
  });

  it("a cookie of an account with no factor beside a Bearer of a member's emailed-link session is refused", async () => {
    // The review's case: the guard verifies the cookie, but the bearer plugin then puts the header's token in the
    // cookie's place and the registration and two-factor routes read the session again. Every named session counts.
    const victim = await member("mfg-mix-v", false);
    const pk = await addPasskeyRow(victim.uuid);
    const victimToken = await emailedLinkSession(victim);
    const attacker = await member("mfg-mix-a", true);
    const signedIn = await call("signInEmail", { email: attacker.email, password }, new Headers());
    expect(signedIn.status).toBe(200);
    expect(await accountHasFactor(attacker.uuid)).toBe(false);
    const attackerCookie = cookiesOf(signedIn);

    const mixed = new Headers({ cookie: attackerCookie, authorization: `Bearer ${victimToken}` });
    for (const [name, body] of ROUTES(undefined, pk)) await expectRefused(name, body, mixed);
    // The other way round (the member's session in the cookie, the other account in the header) is refused too.
    const attackerToken = tokenOf(signedIn)!;
    const cookieName = attackerCookie
      .split("; ")
      .find((pair) => /session_token=/.test(pair))!
      .split("=")[0]!;
    // A signed session cookie, as the library sets it (HMAC-SHA256, standard base64 with padding).
    const ctxSecret = (await getAuth().$context).secret;
    const signature = createHmac("sha256", ctxSecret).update(victimToken).digest("base64");
    const victimCookie = `${cookieName}=${encodeURIComponent(`${victimToken}.${signature}`)}`;
    const own = await call("getSession", undefined, new Headers({ cookie: victimCookie }));
    expect(((await own.json()) as { user?: { id?: string } } | null)?.user?.id).toBe(victim.uuid);
    const swapped = new Headers({
      cookie: victimCookie,
      authorization: `Bearer ${attackerToken}`,
    });
    await expectRefused("generatePasskeyRegistrationOptions", undefined, swapped);
    await expectRefused("deletePasskey", { id: pk }, swapped);
    // Nothing changed on the member's account.
    expect(await passkeys(victim.uuid)).toBe(1);
    expect(await totpOn(victim.uuid)).toBe(false);
    expect(
      (
        await db.queryRow<{
          n: number;
        }>`SELECT count(*)::int AS n FROM "twoFactor" WHERE "userId" = ${victim.uuid}`
      )?.n ?? 0,
    ).toBe(0);
    // The attacker's own account, on its own, is still free to enrol its first factor.
    await expectNotRefused(
      "generatePasskeyRegistrationOptions",
      undefined,
      new Headers({ cookie: attackerCookie }),
    );
  });

  it("an authenticator enrolment started before the first passkey cannot be confirmed later from a session that proved nothing", async () => {
    const m = await member("mfg-plant", false);
    // While the account has no factor, an emailed-link session may start an enrolment and keep the secret.
    const first = bearer(await emailedLinkSession(m));
    const enable = await expectNotRefused("enableTwoFactor", {}, first);
    expect(enable.status).toBe(200);
    const secret = new URL(((await enable.json()) as { totpURI: string }).totpURI).searchParams.get(
      "secret",
    )!;
    expect(await totpOn(m.uuid)).toBe(false);
    // The member then adds a passkey.
    await addPasskeyRow(m.uuid);
    // A new emailed-link session confirming the planted enrolment is refused; nothing is turned on.
    const laterToken = await emailedLinkSession(m);
    await expectRefused("verifyTOTP", { code: totpNow(secret) }, bearer(laterToken));
    await expectRefused("verifyTOTP", { code: totpNow(secret) }, first);
    expect(await totpOn(m.uuid)).toBe(false);
    expect(await factorOf(laterToken)).toBeNull();
    // After a passkey sign-in the member may confirm an authenticator.
    await markSignedInWithPasskey(laterToken);
    const confirmed = await expectNotRefused(
      "verifyTOTP",
      { code: totpNow(secret) },
      bearer(laterToken),
    );
    expect(confirmed.status).toBe(200);
    expect(await totpOn(m.uuid)).toBe(true);
  });

  it("a Bearer header is judged the same as the cookie: bare, signed or any scheme case; a wrong signature is no session", async () => {
    const m = await member("mfg-bearer", false);
    const pk = await addPasskeyRow(m.uuid);
    const token = await emailedLinkSession(m);
    const secret = (await getAuth().$context).secret;
    const signed = `${token}.${sessionTokenSignature(secret, token)}`;
    for (const header of [
      `Bearer ${token}`,
      `Bearer ${signed}`,
      `bearer ${encodeURIComponent(signed)}`,
      `BEARER ${signed}`,
    ]) {
      const headers = new Headers({ authorization: header });
      await expectRefused("generatePasskeyRegistrationOptions", undefined, headers);
      await expectRefused("deletePasskey", { id: pk }, headers);
      await expectRefused("enableTwoFactor", {}, headers);
    }
    // A wrong signature names no session, for the library as for the guard: "not signed in", never a 200.
    const bad = await call(
      "deletePasskey",
      { id: pk },
      new Headers({ authorization: `Bearer ${token}.${sha("wrong")}` }),
    );
    expect(bad.status).toBe(401);
    expect(await passkeys(m.uuid)).toBe(1);
  });

  it("an Impersonation Session never counts as having proved the member's factor", async () => {
    const m = await member("mfg-imp", false);
    const pk = await addPasskeyRow(m.uuid);
    const token = await emailedLinkSession(m);
    await markSignedInWithPasskey(token);
    await db.exec`UPDATE session SET "impersonationId" = ${`ims_${randomBytes(6).toString("hex")}`}
      WHERE token = ${token}`;
    await expectRefused("deletePasskey", { id: pk }, bearer(token));
    await expectRefused("generatePasskeyRegistrationOptions", undefined, bearer(token));
    expect(await passkeys(m.uuid)).toBe(1);
  });
});
