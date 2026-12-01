import { createHmac, randomBytes, randomUUID } from "node:crypto";
import {
  createServer,
  request,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from "node:http";

import { fromPublicId, toPublicId } from "@academorix/db";
import { errorCodeOf } from "@academorix/domain";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { identity } from "~encore/clients";

import type { AuthData } from "../../../../../../platform/service-kit/auth-data";
import { requireFresh } from "../../../../../../platform/service-kit/step-up";
import { idem, testSlug } from "../../../../../../platform/service-kit/testing";
import { recordAccountChange } from "../actions/account-change";
import { accountChangesGate } from "../actions/account-changes-flag";
import { betterAuth } from "../actions/api.action";
import { resolveAuth } from "../services/auth.service";
import { getAuth } from "../services/better-auth.service";
import { db } from "../../../database/database";
import { forgetTrustedDevices } from "../actions/email-change-store";
import { resetOperatorFactorIn } from "../../operator/actions/operator-factor-reset.action";
import { realmFactorProved } from "../services/realm-policy.service";
import { trustedCookieName } from "../actions/trusted-device-plugin";
import { trustedDevicePorts } from "../actions/trusted-device-policy";
import type { TrustFacts } from "../actions/trusted-device-rule";

/*
 * ACA-2770: "Don't ask again on this device". Written for `encore test` (needs the identity database
 * and the other services); not run on the build box. The pure rules run in trusted-device-rule.test.ts.
 *
 * The issue's acceptance tests and the HIGH treatment (threat model T1 to T9, trusted-device-rule.ts):
 *   - the cookie is refused on another browser (none, a copied token in another browser, the other
 *     kind of client) and after it expires (its own time, and a policy shortened since);
 *   - an operator or an official is always asked (never trusted, never used), an "always ask" role too;
 *   - forget (one, all), a password change (the person's, and Better Auth's reset through the
 *     dispatcher), an email change, a factor reset and a recovery each void every trusted device;
 *   - a trusted-device sign-in proves no factor: step-up, the realm's factor and the operator rules
 *     still ask (T3);
 *   - another account's token is refused and that account's device left alone (T2);
 *   - a token works once: replaced on every use, a copy shown afterwards is a reuse and forgets the
 *     device (T1); two requests with one token: one goes on;
 *   - a device is trusted only from a sign-in with the authenticator app, once per session (T8);
 *   - Better Auth's own `trustDevice` makes nothing (T9);
 *   - the sign-in route through the real auth handler, for JSON and form-urlencoded bodies alike;
 *   - the flag off: the sign-in and trust routes answer 404; the list and forget still work.
 * The stricter-only setting is tested in services/platform/settings (definitions and service tests).
 */

const password = randomBytes(18).toString("base64url");

const CHROME_MAC =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const FIREFOX_MAC =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:132.0) Gecko/20100101 Firefox/132.0";
const CHROME_WINDOWS =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const APP_IOS = "Academorix/3.4.0 (iPhone15,2; iOS 18.1) CFNetwork/1568 Darwin/24.1.0";

const ORIGIN = "https://app.academorix.test";

const MEMBER: TrustFacts = {
  flagOn: true,
  operator: false,
  official: false,
  platformDays: "30",
  academies: [],
};

const realPorts = { ...trustedDevicePorts };
let facts: TrustFacts = MEMBER;

beforeEach(() => {
  facts = MEMBER;
  trustedDevicePorts.flag = async () => true;
  trustedDevicePorts.facts = async () => facts;
});
afterEach(() => {
  trustedDevicePorts.flag = realPorts.flag;
  trustedDevicePorts.facts = realPorts.facts;
});

const fieldOf = (v: unknown, k: string): unknown =>
  v !== null && typeof v === "object" ? Reflect.get(v, k) : undefined;
const textOf = (v: unknown): string => (typeof v === "string" ? v : "");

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

/** A Better Auth route called as a client would: the answer as a Response. */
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

/** `name=value` of each cookie a response sets, by name. */
function cookiesSet(r: Response): Map<string, string> {
  const out = new Map<string, string>();
  for (const c of r.headers.getSetCookie()) {
    const pair = (c.split(";")[0] ?? "").trim();
    const i = pair.indexOf("=");
    if (i > 0) out.set(pair.slice(0, i), pair.slice(i + 1));
  }
  return out;
}

/** The RFC 6238 code an authenticator shows now for a base32 secret. */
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

interface TwoStep {
  email: string;
  userId: string;
  uuid: string;
  secret: string;
}

/** A verified account with a password and its authenticator app turned on. */
async function twoStepAccount(label: string): Promise<TwoStep> {
  const email = `${testSlug(label)}@example.test`;
  const u = await identity.createUser({
    email,
    name: "Tala Trust",
    password,
    givenName: "Tala",
    familyName: "Trust",
  });
  const uuid = fromPublicId("user", u.userId);
  await db.exec`UPDATE "user" SET "emailVerified" = true WHERE id = ${uuid}`;
  const token = (await getAuth().api.signInEmail({ body: { email, password } })).token;
  const bearer = new Headers({ authorization: `Bearer ${token}` });
  // An account's first factor needs a fresh emailed code (ACA-2769 D1).
  await db.exec`UPDATE session SET "secondFactor" = 'email_code', "secondFactorAt" = now()
    WHERE token = ${token}`;
  const enabled: unknown = await (await call("enableTwoFactor", { password }, bearer)).json();
  const secret = new URL(textOf(fieldOf(enabled, "totpURI"))).searchParams.get("secret") ?? "";
  expect((await call("verifyTOTP", { code: totpNow(secret) }, bearer)).status).toBe(200);
  return { email, userId: u.userId, uuid, secret };
}

/** The password step: Better Auth opens the challenge; its signed cookie, as `name=value`. */
async function challenge(
  who: TwoStep,
  ua: string,
  origin: string | null = ORIGIN,
): Promise<string> {
  const h = new Headers({ "user-agent": ua });
  if (origin) h.set("origin", origin);
  const r = await call("signInEmail", { email: who.email, password }, h);
  expect(fieldOf(await r.clone().json(), "twoFactorRedirect")).toBe(true);
  for (const [name, value] of cookiesSet(r))
    if (name.endsWith("two_factor")) return `${name}=${value}`;
  throw new Error("no two-factor challenge");
}

/** The second step with the authenticator app: the new session's token and cookie. */
async function finishWithCode(who: TwoStep, cookie: string, ua: string, extra: object = {}) {
  const r = await call(
    "verifyTOTP",
    { code: totpNow(who.secret), ...extra },
    new Headers({ cookie, "user-agent": ua, origin: ORIGIN }),
  );
  expect(r.status).toBe(200);
  const token = textOf(fieldOf(await r.clone().json(), "token"));
  let sessionCookie = "";
  for (const [name, value] of cookiesSet(r))
    if (name.endsWith("session_token")) sessionCookie = `${name}=${value}`;
  return { token, sessionCookie, response: r };
}

/** Trust this browser: the `__Host-` cookie pair it was given. */
async function trustBrowser(who: TwoStep, ua = CHROME_MAC): Promise<string> {
  const signedIn = await finishWithCode(who, await challenge(who, ua), ua);
  const a = await resolveAuth({ cookie: signedIn.sessionCookie });
  const made = await identity.trustThisDevice({ idempotencyKey: idem() }, { authData: a });
  expect(made.deviceToken).toBeUndefined();
  const set = textOf(made.setCookie);
  expect(set).toMatch(/^__Host-academorix-trusted-device-[a-z0-9-]+=[A-Za-z0-9_-]{43}; Path=\/;/);
  expect(set).toContain("HttpOnly");
  expect(set).toContain("Secure");
  expect(set).not.toMatch(/Domain=/i);
  return set.split(";")[0] ?? "";
}

/** Trust this phone: the token for its secure storage. */
async function trustApp(who: TwoStep): Promise<string> {
  const signedIn = await finishWithCode(who, await challenge(who, APP_IOS, null), APP_IOS);
  const a = await resolveAuth({ authorization: `Bearer ${signedIn.token}` });
  const made = await identity.trustThisDevice({ idempotencyKey: idem() }, { authData: a });
  expect(made.setCookie).toBeUndefined();
  return textOf(made.deviceToken);
}

/** The trusted-device step as a browser: the answer and the cookies it set. */
async function trustedStep(
  challengeCookie: string,
  deviceCookie: string | null,
  ua: string,
): Promise<{ status: number; body: unknown; cookies: Map<string, string> }> {
  const cookie = deviceCookie ? `${challengeCookie}; ${deviceCookie}` : challengeCookie;
  const r = await call(
    "trustedDeviceSignIn",
    {},
    new Headers({ cookie, "user-agent": ua, origin: ORIGIN }),
  );
  return { status: r.status, body: await r.json(), cookies: cookiesSet(r) };
}

/** The trusted-device step as the phone app (no Origin, its token in the body). */
async function trustedStepApp(challengeCookie: string, deviceToken: string, ua = APP_IOS) {
  const r = await call(
    "trustedDeviceSignIn",
    { deviceToken },
    new Headers({ cookie: challengeCookie, "user-agent": ua }),
  );
  return { status: r.status, body: await r.json() };
}

const devicesOfUser = async (uuid: string) =>
  (
    await db.queryRow<{ n: number }>`
      SELECT count(*)::int AS n FROM trusted_devices WHERE user_id = ${uuid}`
  )?.n ?? 0;

const eventsOf = (userId: string, action: string) =>
  db.queryAll<{ details: unknown }>`
    SELECT details FROM security_events WHERE actor_id = ${userId} AND action = ${action}`;

describe("a trusted browser skips the sign-in's second step (and nothing else)", () => {
  it("the same browser signs in with the password alone; the token is replaced", async () => {
    const who = await twoStepAccount("td-skip");
    const device = await trustBrowser(who);
    const step = await trustedStep(await challenge(who, CHROME_MAC), device, CHROME_MAC);
    expect(step.status).toBe(200);
    expect(fieldOf(step.body, "signedIn")).toBe(true);
    // The browser's token is only in its cookie, never in the answer.
    expect(fieldOf(step.body, "deviceToken")).toBeUndefined();
    const replaced = step.cookies.get(trustedCookieName());
    expect(replaced).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(`${trustedCookieName()}=${replaced}`).not.toBe(device);
    expect(await eventsOf(who.userId, "trusted_device.used")).toHaveLength(1);
  });

  it("the session it makes proves no factor: step-up and a realm's factor still ask (T3)", async () => {
    const who = await twoStepAccount("td-stepup");
    const device = await trustBrowser(who);
    const step = await trustedStep(await challenge(who, CHROME_MAC), device, CHROME_MAC);
    const token = textOf(fieldOf(step.body, "token"));
    const row = await db.queryRow<{
      f: string | null;
      at: Date | null;
      method: string | null;
    }>`SELECT "secondFactor" AS f, "secondFactorAt" AS at, "signInMethod" AS method
       FROM session WHERE token = ${token}`;
    expect(row).toEqual({ f: null, at: null, method: "password" });
    expect(
      realmFactorProved({ secondFactor: null, secondFactorAt: null, providerMfa: false }),
    ).toBe(false);
    const a: AuthData = await resolveAuth({ authorization: `Bearer ${token}` });
    expect(a.secondFactor ?? null).toBeNull();
    expect(
      (await refusal(requireFresh(a, "standard", { enrolled: async () => ({ enrolled: true }) })))
        .code,
    ).toBe("permission_denied");
  });

  it("is refused on another browser: no cookie, or the token copied into another one", async () => {
    const who = await twoStepAccount("td-other");
    const device = await trustBrowser(who);
    // Another browser holds no cookie: asked, and the box is offered.
    const none = await trustedStep(await challenge(who, FIREFOX_MAC), null, FIREFOX_MAC);
    expect(none.body).toEqual({ signedIn: false, offerDays: 30 });
    // The token copied into Firefox, or onto Windows: refused, and the device stays trusted.
    for (const ua of [FIREFOX_MAC, CHROME_WINDOWS]) {
      const copied = await trustedStep(await challenge(who, ua), device, ua);
      expect(copied.body).toEqual({ signedIn: false, offerDays: 30 });
    }
    expect(await devicesOfUser(who.uuid)).toBe(1);
    const refused = await eventsOf(who.userId, "trusted_device.refused");
    expect(refused.map((e) => fieldOf(e.details, "reason"))).toEqual([
      "other_device",
      "other_device",
    ]);
    // The real browser still works.
    expect(
      fieldOf(
        (await trustedStep(await challenge(who, CHROME_MAC), device, CHROME_MAC)).body,
        "signedIn",
      ),
    ).toBe(true);
  });

  it("a browser's token sent as the app's (no Origin, in the body) is the other kind of client", async () => {
    const who = await twoStepAccount("td-kind");
    const device = await trustBrowser(who);
    const token = device.slice(device.indexOf("=") + 1);
    const step = await trustedStepApp(await challenge(who, CHROME_MAC, null), token, CHROME_MAC);
    expect(step.body).toEqual({ signedIn: false, offerDays: 30 });
  });

  it("a browser never sends its token in the body: a body token with an Origin is ignored", async () => {
    const who = await twoStepAccount("td-bodyweb");
    const appToken = await trustApp(who);
    const r = await call(
      "trustedDeviceSignIn",
      { deviceToken: appToken },
      new Headers({ cookie: await challenge(who, APP_IOS), "user-agent": APP_IOS, origin: ORIGIN }),
    );
    expect(await r.json()).toEqual({ signedIn: false, offerDays: 30 });
  });

  it("is refused after it expires, and once the policy is shorter than its age", async () => {
    const who = await twoStepAccount("td-expiry");
    const device = await trustBrowser(who);
    // Made 10 days ago: the academy shortens the policy to 7 days.
    await db.exec`UPDATE trusted_devices
      SET created_at = now() - interval '10 days', expires_at = now() + interval '20 days'
      WHERE user_id = ${who.uuid}`;
    facts = { ...MEMBER, academies: [{ days: "7", alwaysAsk: [], roles: ["parent"] }] };
    const shortened = await trustedStep(await challenge(who, CHROME_MAC), device, CHROME_MAC);
    expect(shortened.body).toEqual({ signedIn: false, offerDays: 7 });
    // An expired device is forgotten and the browser's cookie taken away.
    expect(await devicesOfUser(who.uuid)).toBe(0);
    expect(shortened.cookies.get(trustedCookieName())).toBe("");
    facts = MEMBER;
    const again = await trustBrowser(who);
    await db.exec`UPDATE trusted_devices
      SET created_at = now() - interval '30 days', expires_at = now() - interval '1 second'
      WHERE user_id = ${who.uuid}`;
    const expired = await trustedStep(await challenge(who, CHROME_MAC), again, CHROME_MAC);
    expect(expired.body).toEqual({ signedIn: false, offerDays: 30 });
  });

  it("another account's token is refused and its device left alone (T2)", async () => {
    const a = await twoStepAccount("td-mine");
    const b = await twoStepAccount("td-theirs");
    const aDevice = await trustBrowser(a);
    const step = await trustedStep(await challenge(b, CHROME_MAC), aDevice, CHROME_MAC);
    expect(step.body).toEqual({ signedIn: false, offerDays: 30 });
    expect(await devicesOfUser(a.uuid)).toBe(1);
    expect(
      fieldOf(
        (await trustedStep(await challenge(a, CHROME_MAC), aDevice, CHROME_MAC)).body,
        "signedIn",
      ),
    ).toBe(true);
  });

  it("works once: a copy shown after the device moved on is a reuse and forgets it (T1)", async () => {
    const who = await twoStepAccount("td-reuse");
    const device = await trustBrowser(who);
    const first = await trustedStep(await challenge(who, CHROME_MAC), device, CHROME_MAC);
    expect(fieldOf(first.body, "signedIn")).toBe(true);
    // The old token again (a copy): refused, the device forgotten, the reuse recorded.
    const copy = await trustedStep(await challenge(who, CHROME_MAC), device, CHROME_MAC);
    expect(copy.body).toEqual({ signedIn: false, offerDays: 30 });
    expect(await devicesOfUser(who.uuid)).toBe(0);
    expect(await eventsOf(who.userId, "trusted_device.reused")).toHaveLength(1);
  });

  it("two requests with one token at once: exactly one signs in, the other must start again", async () => {
    const who = await twoStepAccount("td-race");
    const device = await trustBrowser(who);
    const [c1, c2] = [await challenge(who, CHROME_MAC), await challenge(who, CHROME_MAC)];
    const results = await Promise.all([
      trustedStep(c1, device, CHROME_MAC),
      trustedStep(c2, device, CHROME_MAC),
    ]);
    expect(results.filter((r) => fieldOf(r.body, "signedIn") === true)).toHaveLength(1);
  });

  it("without a challenge (no right password first) there is nothing to skip", async () => {
    const who = await twoStepAccount("td-nochallenge");
    const device = await trustBrowser(who);
    const r = await call(
      "trustedDeviceSignIn",
      {},
      new Headers({ cookie: device, "user-agent": CHROME_MAC, origin: ORIGIN }),
    );
    expect(r.status).toBe(401);
    expect(fieldOf(await r.json(), "code")).toBe("INVALID_TWO_FACTOR_COOKIE");
  });

  it("the challenge is spent: the same challenge never signs in twice", async () => {
    const who = await twoStepAccount("td-spent");
    const device = await trustBrowser(who);
    const c = await challenge(who, CHROME_MAC);
    const first = await trustedStep(c, device, CHROME_MAC);
    const next = `${trustedCookieName()}=${first.cookies.get(trustedCookieName()) ?? ""}`;
    const second = await trustedStep(c, next, CHROME_MAC);
    expect(second.status).toBe(401);
  });
});

describe("the phone app keeps its token in secure storage", () => {
  it("signs in with the body token and gets the next one in the answer", async () => {
    const who = await twoStepAccount("td-app");
    const token = await trustApp(who);
    const step = await trustedStepApp(await challenge(who, APP_IOS, null), token);
    expect(fieldOf(step.body, "signedIn")).toBe(true);
    const next = textOf(fieldOf(step.body, "deviceToken"));
    expect(next).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(next).not.toBe(token);
    const again = await trustedStepApp(await challenge(who, APP_IOS, null), next);
    expect(fieldOf(again.body, "signedIn")).toBe(true);
  });
});

describe("never for operators, officials or an 'always ask' role (T4)", () => {
  it("an operator is always asked: never trusted, never used", async () => {
    const who = await twoStepAccount("td-operator");
    const device = await trustBrowser(who);
    facts = { ...MEMBER, operator: true };
    const step = await trustedStep(await challenge(who, CHROME_MAC), device, CHROME_MAC);
    expect(step.body).toEqual({ signedIn: false, offerDays: 0 });
    const signedIn = await finishWithCode(who, await challenge(who, CHROME_MAC), CHROME_MAC);
    const a = await resolveAuth({ cookie: signedIn.sessionCookie });
    const r = await refusal(identity.trustThisDevice({ idempotencyKey: idem() }, { authData: a }));
    expect(r).toEqual({
      code: "failed_precondition",
      stable: "identity_trusted_device_not_offered",
    });
  });

  it("an official (the real read: an authority membership) is always asked", async () => {
    const who = await twoStepAccount("td-official");
    const device = await trustBrowser(who);
    // The real facts this time, with the flag on: the account is an official of an authority.
    trustedDevicePorts.facts = realPorts.facts;
    await db.exec`INSERT INTO authority_members (authority_id, user_id, role, all_reach, status, source)
      VALUES (${randomUUID()}, ${who.userId}, 'inspector', true, 'active', 'invite')`;
    const step = await trustedStep(await challenge(who, CHROME_MAC), device, CHROME_MAC);
    expect(step.body).toEqual({ signedIn: false, offerDays: 0 });
    expect(
      (await eventsOf(who.userId, "trusted_device.refused")).map((e) =>
        fieldOf(e.details, "policy"),
      ),
    ).toContain("official");
  });

  it("a role an academy marks 'always ask' is asked, and offered no box", async () => {
    const who = await twoStepAccount("td-always");
    const device = await trustBrowser(who);
    facts = { ...MEMBER, academies: [{ days: "30", alwaysAsk: ["admin"], roles: ["admin"] }] };
    const step = await trustedStep(await challenge(who, CHROME_MAC), device, CHROME_MAC);
    expect(step.body).toEqual({ signedIn: false, offerDays: 0 });
  });

  it("anything unreadable refuses (the roster, a setting, a member's roles)", async () => {
    const who = await twoStepAccount("td-unreadable");
    const device = await trustBrowser(who);
    for (const f of [
      { ...MEMBER, operator: null },
      { ...MEMBER, academies: null },
      { ...MEMBER, academies: [{ days: "30", alwaysAsk: [], roles: null }] },
    ]) {
      facts = f;
      const step = await trustedStep(await challenge(who, CHROME_MAC), device, CHROME_MAC);
      expect(step.body).toEqual({ signedIn: false, offerDays: 0 });
    }
  });
});

describe("trusting a device (T8, T9)", () => {
  it("only from the session a sign-in with the authenticator app made, once", async () => {
    const who = await twoStepAccount("td-once");
    const signedIn = await finishWithCode(who, await challenge(who, CHROME_MAC), CHROME_MAC);
    const a = await resolveAuth({ cookie: signedIn.sessionCookie });
    await identity.trustThisDevice({ idempotencyKey: idem() }, { authData: a });
    expect(
      await refusal(identity.trustThisDevice({ idempotencyKey: idem() }, { authData: a })),
    ).toEqual({ code: "failed_precondition", stable: "identity_trusted_device_already" });
    expect(await devicesOfUser(who.uuid)).toBe(1);
  });

  it("never from a backup code, a step-up later on, or after ten minutes", async () => {
    const who = await twoStepAccount("td-proof");
    const signedIn = await finishWithCode(who, await challenge(who, CHROME_MAC), CHROME_MAC);
    const a = await resolveAuth({ cookie: signedIn.sessionCookie });
    const sessionId = a.sessionID ?? "";
    await db.exec`UPDATE session SET "secondFactor" = 'backup_code' WHERE id = ${sessionId}`;
    expect(
      (await refusal(identity.trustThisDevice({ idempotencyKey: idem() }, { authData: a }))).stable,
    ).toBe("identity_trusted_device_sign_in_only");
    await db.exec`UPDATE session SET "secondFactor" = 'totp',
      "secondFactorAt" = "createdAt" + interval '5 minutes' WHERE id = ${sessionId}`;
    expect(
      (await refusal(identity.trustThisDevice({ idempotencyKey: idem() }, { authData: a }))).stable,
    ).toBe("identity_trusted_device_sign_in_only");
    await db.exec`UPDATE session SET "createdAt" = now() - interval '11 minutes',
      "secondFactorAt" = now() - interval '11 minutes' WHERE id = ${sessionId}`;
    expect(
      (await refusal(identity.trustThisDevice({ idempotencyKey: idem() }, { authData: a }))).stable,
    ).toBe("identity_trusted_device_sign_in_only");
    expect(await devicesOfUser(who.uuid)).toBe(0);
  });

  it("an account keeps at most ten devices: the oldest goes", async () => {
    const who = await twoStepAccount("td-cap");
    for (let i = 0; i < 11; i += 1) await trustApp(who);
    expect(await devicesOfUser(who.uuid)).toBe(10);
  });

  it("Better Auth's own 'trust this device' makes nothing (T9)", async () => {
    const who = await twoStepAccount("td-ba");
    const signedIn = await finishWithCode(who, await challenge(who, CHROME_MAC), CHROME_MAC, {
      trustDevice: true,
    });
    for (const name of cookiesSet(signedIn.response).keys())
      expect(name).not.toMatch(/trust_device/);
    const rows = await db.queryRow<{ n: number }>`
      SELECT count(*)::int AS n FROM verification WHERE identifier LIKE 'trust-device-%' AND value = ${who.uuid}`;
    expect(rows?.n).toBe(0);
    expect(await devicesOfUser(who.uuid)).toBe(0);
  });

  it("not in a support session or with an API key", async () => {
    const who = await twoStepAccount("td-person");
    const signedIn = await finishWithCode(who, await challenge(who, CHROME_MAC), CHROME_MAC);
    const a = await resolveAuth({ cookie: signedIn.sessionCookie });
    const support: AuthData = {
      ...a,
      actingFor: {
        operatorUserID: "usr_operator",
        operatorName: "Op",
        grantID: "grt_x",
        grantScope: "root",
        sessionID: "ses_x",
        special: false,
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
      },
    };
    expect(
      (await refusal(identity.trustThisDevice({ idempotencyKey: idem() }, { authData: support })))
        .code,
    ).toBe("permission_denied");
    const key: AuthData = { ...a, method: "api_key" };
    expect(
      (await refusal(identity.trustThisDevice({ idempotencyKey: idem() }, { authData: key }))).code,
    ).toBe("permission_denied");
  });
});

describe("the list, forget one and forget all", () => {
  it("lists label, kind and times, marks this browser, and forgets one", async () => {
    const who = await twoStepAccount("td-list");
    const device = await trustBrowser(who);
    await trustApp(who);
    const signedIn = await finishWithCode(who, await challenge(who, CHROME_MAC), CHROME_MAC);
    const a = await resolveAuth({ cookie: signedIn.sessionCookie });
    const list = await identity.myTrustedDevices({ cookie: device }, { authData: a });
    expect(list.offerDays).toBe(30);
    expect(list.devices).toHaveLength(2);
    const here = list.devices.find((d) => d.current);
    expect(here).toMatchObject({ browser: "Chrome", os: "macOS", client: "web", current: true });
    expect(list.devices.find((d) => !d.current)).toMatchObject({
      browser: "Academorix app",
      client: "app",
    });
    // Nothing in the list can be used to sign in.
    expect(JSON.stringify(list)).not.toContain(device.slice(device.indexOf("=") + 1));
    const gone = await identity.forgetMyTrustedDevice(
      { id: here?.id ?? "", idempotencyKey: idem(), cookie: device },
      { authData: a },
    );
    expect(gone.forgotten).toBe(true);
    expect(textOf(gone.setCookie)).toContain("Max-Age=0");
    expect(await devicesOfUser(who.uuid)).toBe(1);
    const step = await trustedStep(await challenge(who, CHROME_MAC), device, CHROME_MAC);
    expect(fieldOf(step.body, "signedIn")).toBe(false);
  });

  it("another account's device can't be forgotten (it is not found, and stays)", async () => {
    const a = await twoStepAccount("td-forget-a");
    const b = await twoStepAccount("td-forget-b");
    await trustApp(a);
    const aRow = await db.queryRow<{ id: string }>`
      SELECT id::text AS id FROM trusted_devices WHERE user_id = ${a.uuid}`;
    const signedIn = await finishWithCode(b, await challenge(b, CHROME_MAC), CHROME_MAC);
    const bAuth = await resolveAuth({ cookie: signedIn.sessionCookie });
    const out = await identity.forgetMyTrustedDevice(
      { id: aRow?.id ?? "", idempotencyKey: idem() },
      { authData: bAuth },
    );
    expect(out.forgotten).toBe(false);
    expect(await devicesOfUser(a.uuid)).toBe(1);
    expect(
      (
        await refusal(
          identity.forgetMyTrustedDevice(
            { id: "not-a-uuid", idempotencyKey: idem() },
            { authData: bAuth },
          ),
        )
      ).stable,
    ).toBe("identity_trusted_device_not_found");
  });

  it("forget all voids every device", async () => {
    const who = await twoStepAccount("td-forget-all");
    const device = await trustBrowser(who);
    await trustApp(who);
    const signedIn = await finishWithCode(who, await challenge(who, CHROME_MAC), CHROME_MAC);
    const a = await resolveAuth({ cookie: signedIn.sessionCookie });
    const out = await identity.forgetMyTrustedDevices({ idempotencyKey: idem() }, { authData: a });
    expect(out.forgotten).toBe(2);
    expect(await devicesOfUser(who.uuid)).toBe(0);
    expect(
      fieldOf(
        (await trustedStep(await challenge(who, CHROME_MAC), device, CHROME_MAC)).body,
        "signedIn",
      ),
    ).toBe(false);
  });
});

describe("account changes void every trusted device (T6)", () => {
  it("a password change", async () => {
    const before = accountChangesGate.flag;
    accountChangesGate.flag = async () => true;
    try {
      const who = await twoStepAccount("td-pw");
      await trustApp(who);
      const signedIn = await finishWithCode(who, await challenge(who, CHROME_MAC), CHROME_MAC);
      const a = await resolveAuth({ cookie: signedIn.sessionCookie });
      await identity.changeMyPassword(
        { idempotencyKey: idem(), currentPassword: password, newPassword: `${password}-Next!9` },
        { authData: a },
      );
      expect(await devicesOfUser(who.uuid)).toBe(0);
    } finally {
      accountChangesGate.flag = before;
    }
  });

  it("Better Auth's reset or change of password, two-step off, a recovery: through the dispatcher", async () => {
    for (const event of [
      "password.changed",
      "totp.disabled",
      "recovery.started",
      "recovery.finished",
    ] as const) {
      const who = await twoStepAccount(`td-net-${event.replace(/\W/g, "")}`);
      await trustApp(who);
      await recordAccountChange({ event, userUuid: who.uuid, dedupe: `td-${randomUUID()}` });
      expect(await devicesOfUser(who.uuid), event).toBe(0);
    }
  });

  it("an email change (inside its transaction), Better Auth's leftover rows too", async () => {
    const who = await twoStepAccount("td-email");
    await trustApp(who);
    await db.exec`INSERT INTO verification (id, identifier, value, "expiresAt", "createdAt", "updatedAt")
      VALUES (${randomUUID()}, ${`trust-device-${randomUUID()}`}, ${who.uuid}, now() + interval '30 days', now(), now())`;
    const tx = await db.begin();
    try {
      expect(await forgetTrustedDevices(tx, who.uuid)).toBe(2);
      await tx.commit();
    } catch (e) {
      await tx.rollback();
      throw e;
    }
    expect(await devicesOfUser(who.uuid)).toBe(0);
  });

  it("a factor reset or an approved recovery (resetOperatorFactorIn, also the staff reset)", async () => {
    const who = await twoStepAccount("td-reset");
    await trustApp(who);
    const tx = await db.begin();
    try {
      await resetOperatorFactorIn(tx, who.uuid);
      await tx.commit();
    } catch (e) {
      await tx.rollback();
      throw e;
    }
    expect(await devicesOfUser(who.uuid)).toBe(0);
  });

  it("only the changed account's devices go", async () => {
    const a = await twoStepAccount("td-iso-a");
    const b = await twoStepAccount("td-iso-b");
    await trustApp(a);
    await trustApp(b);
    await recordAccountChange({
      event: "password.changed",
      userUuid: a.uuid,
      dedupe: `td-${randomUUID()}`,
    });
    expect(await devicesOfUser(a.uuid)).toBe(0);
    expect(await devicesOfUser(b.uuid)).toBe(1);
  });
});

describe("the flag", () => {
  it("off: the sign-in and trust routes answer 404; the list and forget still work", async () => {
    const who = await twoStepAccount("td-flag");
    const device = await trustBrowser(who);
    const signedIn = await finishWithCode(who, await challenge(who, CHROME_MAC), CHROME_MAC);
    const a = await resolveAuth({ cookie: signedIn.sessionCookie });
    trustedDevicePorts.flag = async () => false;
    trustedDevicePorts.facts = realPorts.facts;
    const step = await trustedStep(await challenge(who, CHROME_MAC), device, CHROME_MAC);
    expect(step.status).toBe(404);
    expect(
      (await refusal(identity.trustThisDevice({ idempotencyKey: idem() }, { authData: a }))).stable,
    ).toBe("identity_trusted_devices_unavailable");
    const list = await identity.myTrustedDevices({ cookie: device }, { authData: a });
    expect(list).toMatchObject({ offerDays: 0 });
    expect(list.devices).toHaveLength(1);
    expect(
      (await identity.forgetMyTrustedDevices({ idempotencyKey: idem() }, { authData: a }))
        .forgotten,
    ).toBe(1);
  });
});

describe("the sign-in route through the real auth handler (JSON and form-urlencoded)", () => {
  let server: Server;
  let port = 0;
  beforeAll(async () => {
    server = createServer((req: IncomingMessage, res: ServerResponse) => {
      Promise.resolve(betterAuth(req, res)).catch(() => {
        if (!res.headersSent) res.writeHead(500);
        res.end();
      });
    });
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    const where = server.address();
    port = typeof where === "object" && where ? where.port : 0;
  });
  afterAll(() => new Promise<void>((done) => server.close(() => done())));

  function post(
    path: string,
    contentType: string,
    body: string,
    headers: Record<string, string>,
  ): Promise<{ status: number; body: string }> {
    return new Promise((resolve, reject) => {
      const r = request(
        {
          hostname: "127.0.0.1",
          port,
          method: "POST",
          path,
          headers: {
            ...headers,
            "content-type": contentType,
            "content-length": String(Buffer.byteLength(body)),
          },
        },
        (res) => {
          const chunks: Buffer[] = [];
          res.on("data", (c: Buffer) => chunks.push(c));
          res.on("end", () =>
            resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks).toString("utf8") }),
          );
        },
      );
      r.on("error", reject);
      r.end(body);
    });
  }

  it("the app's token signs in for both content types; a wrong one is asked for both", async () => {
    const who = await twoStepAccount("td-raw");
    let token = await trustApp(who);
    for (const [type, encode] of [
      ["application/json", (t: string) => JSON.stringify({ deviceToken: t })],
      [
        "application/x-www-form-urlencoded",
        (t: string) => new URLSearchParams({ deviceToken: t }).toString(),
      ],
    ] as const) {
      const ok = await post("/auth/trusted-device/sign-in", type, encode(token), {
        cookie: await challenge(who, APP_IOS, null),
        "user-agent": APP_IOS,
      });
      expect(ok.status, type).toBe(200);
      const body: unknown = JSON.parse(ok.body);
      expect(fieldOf(body, "signedIn"), type).toBe(true);
      token = textOf(fieldOf(body, "deviceToken"));
      const wrong = await post(
        "/auth/trusted-device/sign-in",
        type,
        encode(randomBytes(32).toString("base64url")),
        {
          cookie: await challenge(who, APP_IOS, null),
          "user-agent": APP_IOS,
        },
      );
      expect(wrong.status, type).toBe(200);
      expect(JSON.parse(wrong.body), type).toEqual({ signedIn: false, offerDays: 30 });
    }
    expect(toPublicId("user", who.uuid)).toBe(who.userId);
  });
});
