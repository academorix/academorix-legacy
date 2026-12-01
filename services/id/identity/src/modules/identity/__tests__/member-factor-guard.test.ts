import { createHmac, randomBytes } from "node:crypto";

import { fromPublicId } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { identity } from "~encore/clients";

import { idem, testSlug } from "../../../../../../platform/service-kit/testing";
import { resolveAuth } from "../services/auth.service";
import { issueBackupCodes } from "../actions/backup-codes";
import { getAuth } from "../services/better-auth.service";
import { db } from "../../../database/database";
import { sessionRotationGate } from "../actions/session-rotation";

// ACA-2769: these tests run with session rotation on (`identity.sessionRotation`), whatever the
// environment's default for the flag.
beforeAll(() => {
  sessionRotationGate.flag = async () => true;
});

/*
 * ACA-2437, fresh since ACA-2769: once an account has a second factor, removing a passkey, turning
 * the authenticator off, reading it, finishing an authenticator enrolment from a session and
 * changing the address need a session that proved a STRONG factor in the last few minutes; every
 * session a request names is judged (a cookie and a Bearer header); an Impersonation Session never
 * counts. Through the real Better Auth routes. Written for `encore test`; not run on the build box.
 */

const password = randomBytes(18).toString("base64url");

const fieldOf = (v: unknown, k: string): unknown =>
  v !== null && typeof v === "object" ? Reflect.get(v, k) : undefined;

/** A Better Auth route called as a browser would: the answer as a Response. */
async function call(name: string, body: unknown, headers: Headers): Promise<Response> {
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

const errorCode = async (r: Response) => fieldOf(await r.clone().json(), "code");

async function refused(name: string, body: unknown, headers: Headers) {
  const r = await call(name, body, headers);
  expect(r.status, name).toBe(403);
  expect(await errorCode(r), name).toBe("SECOND_FACTOR_REQUIRED");
}

async function notRefused(name: string, body: unknown, headers: Headers): Promise<Response> {
  const r = await call(name, body, headers);
  expect(await errorCode(r), name).not.toBe("SECOND_FACTOR_REQUIRED");
  return r;
}

async function member(label: string) {
  const email = `${testSlug(label)}@example.test`;
  const u = await identity.createUser({
    email,
    name: "Mona Member",
    password,
    givenName: "Mona",
    familyName: "Member",
  });
  return { email, userId: u.userId, uuid: fromPublicId("user", u.userId) };
}

async function addPasskeyRow(uuid: string): Promise<string> {
  const id = `pk-${randomBytes(6).toString("hex")}`;
  await db.exec`INSERT INTO "passkey" (id, "publicKey", "userId", "credentialID", counter, "deviceType", "backedUp")
    VALUES (${id}, ${"test-public-key"}, ${uuid}, ${`cred-${id}`}, 0, 'multiDevice', true)`;
  return id;
}

/** A session that proved no factor (an emailed link, a trusted-device password). */
async function plainSession(uuid: string): Promise<string> {
  const s = await (await getAuth().$context).internalAdapter.createSession(uuid);
  if (!s) throw new Error("no session");
  return s.token;
}

const bearer = (token: string) => new Headers({ authorization: `Bearer ${token}` });

/** Stamp a session as having proved `factor`, `minutesAgo` minutes ago. */
async function proved(token: string, factor: string, minutesAgo = 0) {
  await db.exec`UPDATE "session" SET "secondFactor" = ${factor},
    "secondFactorAt" = now() - make_interval(mins => ${minutesAgo}) WHERE token = ${token}`;
}

const passkeys = async (uuid: string) =>
  (
    await db.queryRow<{
      n: number;
    }>`SELECT count(*)::int AS n FROM passkey WHERE "userId" = ${uuid}`
  )?.n ?? 0;

describe("the member factor guard (ACA-2437, ACA-2769)", () => {
  it("removing a passkey or reading the authenticator needs a fresh strong proof", async () => {
    const m = await member("mfg-fresh");
    const pk = await addPasskeyRow(m.uuid);
    const token = await plainSession(m.uuid);
    await refused("deletePasskey", { id: pk }, bearer(token));
    await refused("getTOTPURI", { password }, bearer(token));
    // Proved an hour ago at sign-in: not "just now".
    await proved(token, "passkey", 60);
    await refused("deletePasskey", { id: pk }, bearer(token));
    // The mailbox never removes the enrolled factor.
    await proved(token, "email_code");
    await refused("deletePasskey", { id: pk }, bearer(token));
    expect(await passkeys(m.uuid)).toBe(1);
    // A passkey proved just now: allowed.
    await proved(token, "passkey");
    const ok = await notRefused("deletePasskey", { id: pk }, bearer(token));
    expect(ok.status).toBe(200);
    expect(await passkeys(m.uuid)).toBe(0);
  });

  it("the step-up itself opens the route, on the session's new token", async () => {
    const m = await member("mfg-stepup");
    const pk = await addPasskeyRow(m.uuid);
    const [code = ""] = await issueBackupCodes(m.uuid);
    const token = await plainSession(m.uuid);
    const a = await resolveAuth({ authorization: `Bearer ${token}` });
    const r = await identity.stepUp({ idempotencyKey: idem(), code }, { authData: a });
    const next = r.sessionToken ?? "";
    expect(next).not.toBe("");
    // The old token is no session any more (Better Auth answers "not signed in").
    expect((await call("deletePasskey", { id: pk }, bearer(token))).status).toBe(401);
    expect((await notRefused("deletePasskey", { id: pk }, bearer(next))).status).toBe(200);
  });

  it("changing the address: a fresh strong proof with a factor; the emailed code without one", async () => {
    const withFactor = await member("mfg-mail-a");
    await addPasskeyRow(withFactor.uuid);
    const t1 = await plainSession(withFactor.uuid);
    const body = { newEmail: `${testSlug("mfg-new")}@example.test` };
    await refused("changeEmail", body, bearer(t1));
    await proved(t1, "email_code");
    await refused("changeEmail", body, bearer(t1));
    await proved(t1, "totp");
    await notRefused("changeEmail", body, bearer(t1));

    const without = await member("mfg-mail-b");
    const t2 = await plainSession(without.uuid);
    await refused("changeEmail", { newEmail: `${testSlug("mfg-new2")}@example.test` }, bearer(t2));
    await proved(t2, "email_code");
    const ok = await notRefused(
      "changeEmail",
      { newEmail: `${testSlug("mfg-new3")}@example.test` },
      bearer(t2),
    );
    expect(ok.status).not.toBe(403);
  });

  it("an account with no factor has nothing to remove: its routes are not refused by the guard", async () => {
    const m = await member("mfg-none");
    const token = await plainSession(m.uuid);
    const r = await notRefused("getTOTPURI", { password }, bearer(token));
    expect(r.status).not.toBe(403);
  });

  it("finishing an account's FIRST authenticator needs a fresh standard proof: a session alone is refused (ACA-2769 D1)", async () => {
    const m = await member("mfg-first");
    // Refused: a session that proved nothing, a stale emailed code, a stamped Impersonation Session.
    const bare = await plainSession(m.uuid);
    await refused("verifyTOTP", { code: "000000" }, bearer(bare));
    const stale = await plainSession(m.uuid);
    await proved(stale, "email_code", 11);
    await refused("verifyTOTP", { code: "000000" }, bearer(stale));
    const imp = await plainSession(m.uuid);
    await proved(imp, "email_code");
    await db.exec`UPDATE "session" SET "impersonationId" = ${`ims_${randomBytes(6).toString("hex")}`}
      WHERE token = ${imp}`;
    await refused("verifyTOTP", { code: "000000" }, bearer(imp));
    // Allowed past the guard: the code emailed to the member, confirmed a moment ago (the wrong
    // code is then Better Auth's own answer, never the guard's).
    const confirmed = await plainSession(m.uuid);
    await proved(confirmed, "email_code");
    const r = await notRefused("verifyTOTP", { code: "000000" }, bearer(confirmed));
    expect(r.status).not.toBe(200);
    const on = await db.queryRow<{ on: boolean | null }>`
      SELECT "twoFactorEnabled" AS on FROM "user" WHERE id = ${m.uuid}`;
    expect(on?.on ?? false).toBe(false);
  });

  it("every session a request names is judged: a proved cookie never vouches for another session's Bearer", async () => {
    const victim = await member("mfg-victim");
    const pk = await addPasskeyRow(victim.uuid);
    const victimToken = await plainSession(victim.uuid);
    const other = await member("mfg-other");
    const otherToken = await plainSession(other.uuid);
    await proved(otherToken, "passkey");
    // The other account's proved session as a signed cookie, as the library sets it.
    const ctx = await getAuth().$context;
    const signature = createHmac("sha256", ctx.secret).update(otherToken).digest("base64");
    const cookie = `${ctx.authCookies.sessionToken.name}=${encodeURIComponent(`${otherToken}.${signature}`)}`;
    await refused(
      "deletePasskey",
      { id: pk },
      new Headers({ cookie, authorization: `Bearer ${victimToken}` }),
    );
    expect(await passkeys(victim.uuid)).toBe(1);
  });

  it("an Impersonation Session never counts as having proved the member's factor", async () => {
    const m = await member("mfg-imp");
    const pk = await addPasskeyRow(m.uuid);
    const token = await plainSession(m.uuid);
    await proved(token, "passkey");
    await db.exec`UPDATE "session" SET "impersonationId" = ${`ims_${randomBytes(6).toString("hex")}`}
      WHERE token = ${token}`;
    await refused("deletePasskey", { id: pk }, bearer(token));
    expect(await passkeys(m.uuid)).toBe(1);
  });
});
