import { createHash, randomBytes } from "node:crypto";

import { fromPublicId, toPublicId, uuidv7 } from "@academorix/db";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { identity, settings, tenancy } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { envConfig } from "#lib/env-config";
import { consume } from "#lib/rate-limit";
import { authAs, grant, idem, testSlug } from "#lib/testing";
import { auditRecorded } from "../../../../../../platform/audit/src/infra/topics";
import { resolveAuth } from "../services/auth.service";
import { getAuth } from "../services/better-auth.service";
import { signupAttempts } from "../../../infra/cache";
import { redeemHandoff } from "../../console/services/console-handoff-redeem.service";
import { onCustomDomainRemoved } from "../actions/custom-host-sign-in.action";
import { db } from "../../../infra/database";
import {
  DESKTOP_AUTHORIZE_LIMIT,
  DESKTOP_CODE_TTL_MS,
  DESKTOP_EXCHANGE_LIMIT,
  DESKTOP_FRESH_MS,
  DESKTOP_USER_AGENT,
  desktopFreshMs,
  desktopHash,
  authorizeDesktopFrom,
  desktopOriginAllowedBy,
  desktopSignInDeps,
  desktopUserAgent,
  desktopVerifierMatches,
  exchangeDesktopCode,
  isBrowserSignIn,
  type DesktopOriginRules,
} from "../actions/desktop-sign-in.action";
import { devOutboxEntry } from "../services/mailer.service";
import { withUser } from "../services/membership-store.service";
import {
  deviceLabel,
  DESKTOP_APP_LABEL,
  markAppSession,
  sendSignInAlert,
  sessionClientOf,
} from "../../sign_in/services/sign-in-alert.service";

/*
 * Desktop sign-in through the system browser (backlog 3D.4). The browser's session mints a
 * one-time code bound to the app's PKCE challenge and state; the app exchanges it for a session
 * of its own. Every credential here is made per run; nothing is a fixed value in a file.
 */

const password = randomBytes(18).toString("base64url");
const APP_UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AcademorixDesktop/1.2.3";
const CHROME =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36";
const PHONE = "Academorix/1.4.0 CFNetwork/1568.200.51 Darwin/24.1.0";

const realDeps = { ...desktopSignInDeps };
afterEach(() => {
  Object.assign(desktopSignInDeps, realDeps);
  vi.useRealTimers();
});

const pkce = () => {
  const verifier = randomBytes(32).toString("base64url");
  return {
    verifier,
    challenge: createHash("sha256").update(verifier).digest("base64url"),
    state: randomBytes(16).toString("base64url"),
  };
};

const codeOf = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

/**
 * A person signed in from `userAgent` (a browser by default); `tenantId` makes them a member
 * with that academy active.
 */
async function person(tag: string, tenantId?: string, userAgent: string | null = CHROME) {
  const email = `${testSlug(tag)}@example.test`;
  const user = await identity.createUser({
    email,
    name: "Dana Desk",
    password,
    givenName: "Dana",
    familyName: "Desk",
  });
  if (tenantId)
    await identity.addMembership({ userId: user.userId, tenantId, personas: ["family"] });
  let token = (
    await getAuth().api.signInEmail({
      body: { email, password },
      ...(userAgent ? { headers: new Headers({ "user-agent": userAgent }) } : {}),
    })
  ).token;
  if (tenantId) {
    const switched = await identity.switchTenant(
      { idempotencyKey: idem(), tenantId },
      { authData: await resolveAuth({ authorization: `Bearer ${token}` }) },
    );
    // The switch replaced the session's token (ACA-2769).
    token = switched.sessionToken ?? token;
  }
  return { token, email, userId: user.userId, uuid: fromPublicId("user", user.userId) };
}

/**
 * The session's own cookie (`name=signed value`), exactly as a client receives it: any call
 * that re-sets the session cookie hands the signed value to a bearer client too
 * (`set-auth-token`), which is how an app could present its token as a cookie.
 */
async function cookieOf(token: string): Promise<string> {
  const r = await getAuth().api.updateUser({
    headers: new Headers({ authorization: `Bearer ${token}` }),
    body: { name: "Dana Desk" },
    returnHeaders: true,
  });
  for (const c of r.headers.getSetCookie()) {
    const pair = c.split(";")[0]!.trim();
    if (pair.slice(0, pair.indexOf("=")).endsWith("session_token")) return pair;
  }
  throw new Error("the session cookie was not set");
}

/** The session presented the way a browser does: its cookie through the real authHandler. */
async function browser(token: string): Promise<AuthData> {
  const a = await resolveAuth({ cookie: await cookieOf(token) });
  expect(a.method).toBe("session_cookie");
  return a;
}

async function mint(token: string, p = pkce()) {
  const r = await identity.authorizeDesktop(
    { state: p.state, codeChallenge: p.challenge },
    { authData: await browser(token) },
  );
  return { ...p, code: r.code, expiresAt: r.expiresAt };
}

describe("desktop sign-in helpers", () => {
  it("accepts only the S256 pre-image of the challenge", () => {
    const p = pkce();
    expect(desktopVerifierMatches(p.verifier, p.challenge)).toBe(true);
    expect(desktopVerifierMatches(pkce().verifier, p.challenge)).toBe(false);
    expect(desktopVerifierMatches("short", desktopHash("short"))).toBe(false);
    expect(desktopVerifierMatches(p.verifier, "not-a-challenge")).toBe(false);
  });

  it("records the app's own user agent, or the marker when the request names none", () => {
    expect(desktopUserAgent(APP_UA)).toBe(APP_UA);
    expect(desktopUserAgent("Mozilla/5.0 Chrome/130")).toBe(DESKTOP_USER_AGENT);
    expect(desktopUserAgent(undefined)).toBe(DESKTOP_USER_AGENT);
    expect(desktopUserAgent(`${"x".repeat(600)} AcademorixDesktop/1`).length).toBe(512);
    expect(deviceLabel(DESKTOP_USER_AGENT).browser).toBe(DESKTOP_APP_LABEL);
  });
});

describe("who may mint is read from the session rows, not from the request", () => {
  const p = pkce();
  const req = { state: p.state, codeChallenge: p.challenge };

  it("a browser sign-in is a chain of unmarked sessions whose sign-in carries a browser's user agent", () => {
    const row = (over: Partial<Parameters<typeof isBrowserSignIn>[0][number]> = {}) => ({
      parentSessionId: null,
      userAgent: CHROME,
      client: null,
      impersonationId: null,
      ...over,
    });
    expect(isBrowserSignIn([row()])).toBe(true);
    // A custom-domain session of a browser sign-in.
    expect(
      isBrowserSignIn([row({ parentSessionId: "s0", userAgent: "academorix-custom-host" }), row()]),
    ).toBe(true);
    expect(isBrowserSignIn([])).toBe(false);
    expect(isBrowserSignIn([row({ client: "desktop" })])).toBe(false);
    expect(isBrowserSignIn([row({ client: "mobile" })])).toBe(false);
    expect(isBrowserSignIn([row({ userAgent: APP_UA })])).toBe(false);
    expect(isBrowserSignIn([row({ userAgent: PHONE })])).toBe(false);
    expect(isBrowserSignIn([row({ userAgent: "" })])).toBe(false);
    expect(isBrowserSignIn([row({ userAgent: null })])).toBe(false);
    expect(isBrowserSignIn([row({ impersonationId: "ims_1" })])).toBe(false);
    // A console session handed over from a phone.
    expect(
      isBrowserSignIn([
        row({ parentSessionId: "s0", userAgent: "academorix-console-handoff" }),
        row({ userAgent: PHONE }),
      ]),
    ).toBe(false);
    expect(
      isBrowserSignIn([row({ parentSessionId: "s0" }), row({ client: "mobile", userAgent: "" })]),
    ).toBe(false);
    // The parent is gone or was not read: not a sign-in we can vouch for.
    expect(isBrowserSignIn([row({ parentSessionId: "s0" })])).toBe(false);
  });

  it("the phone app's sessions are marked when they are created", async () => {
    expect(sessionClientOf(PHONE)).toBe("mobile");
    expect(sessionClientOf("okhttp/4.12.0")).toBe("mobile");
    expect(sessionClientOf(CHROME)).toBeNull();
    expect(sessionClientOf(APP_UA)).toBeNull();
    expect(sessionClientOf("")).toBeNull();
    const { token } = await person("dm1", undefined, PHONE);
    const row = await db.queryRow<{ client: string | null }>`
      SELECT "client" FROM "session" WHERE token = ${token}`;
    expect(row?.client).toBe("mobile");
  });

  it("a desktop app's token presented as a cookie cannot mint another desktop session", async () => {
    const { token } = await person("dm2");
    const m = await mint(token);
    const out = await exchangeDesktopCode(
      { code: m.code, codeVerifier: m.verifier, state: m.state },
      APP_UA,
    );
    // The real thing: the app's signed cookie value through the authHandler.
    const asCookie = await resolveAuth({ cookie: await cookieOf(out.token) });
    expect(asCookie.method).toBe("session_cookie");
    expect(await codeOf(identity.authorizeDesktop(req, { authData: asCookie }))).toBe(
      "unauthenticated",
    );
    // Even with the marker gone, its user agent gives it away.
    await db.exec`UPDATE "session" SET "client" = NULL WHERE token = ${out.token}`;
    expect(await codeOf(identity.authorizeDesktop(req, { authData: asCookie }))).toBe(
      "unauthenticated",
    );
  });

  it("the phone app's token presented as a cookie cannot mint", async () => {
    const phone = await person("dm3", undefined, PHONE);
    expect(
      await codeOf(identity.authorizeDesktop(req, { authData: await browser(phone.token) })),
    ).toBe("unauthenticated");
    // A session created server-side for the app (native passkey sign-in) has no user agent.
    const bare = await person("dm4", undefined, null);
    expect(
      await codeOf(identity.authorizeDesktop(req, { authData: await browser(bare.token) })),
    ).toBe("unauthenticated");
    await markAppSession({ token: bare.token }, "mobile");
    const row = await db.queryRow<{ client: string | null }>`
      SELECT "client" FROM "session" WHERE token = ${bare.token}`;
    expect(row?.client).toBe("mobile");
  });

  it("a console session handed over from a phone cannot mint", async () => {
    const { tenantId } = await tenancy.provisionTenant({
      businessType: "academy",
      brandColor: "#123456",
      reportingCurrency: "AED",
      sports: [],
      flags: {},
      scopeConfig: { enabled: ["academy", "team"] },
      accountId: null,
      accountName: "Desktop group",
      slug: testSlug("dmh"),
      name: "Desktop Academy",
    });
    const phone = await person("dm5", tenantId, PHONE);
    const h = await identity.createConsoleHandoff({
      authData: await resolveAuth({ authorization: `Bearer ${phone.token}` }),
    });
    const web = await redeemHandoff(h.token);
    expect(web).not.toBeNull();
    expect(
      await codeOf(identity.authorizeDesktop(req, { authData: await browser(web!.sessionToken) })),
    ).toBe("unauthenticated");
  });
});

describe("the page that asks must be a console page", () => {
  const custom = async (host: string) => (host === "portal.example.com" ? "ten_a" : null);
  const production: DesktopOriginRules = {
    consoleUrl: "https://console.academorix.com",
    apex: "academorix.com",
    local: false,
    customHostTenant: custom,
    memberSlugs: async () => ["elite"],
  };
  const staging: DesktopOriginRules = {
    consoleUrl: "https://staging.console.academorix.com",
    apex: "",
    local: false,
    customHostTenant: custom,
    memberSlugs: async () => ["elite"],
  };
  const local: DesktopOriginRules = {
    consoleUrl: "http://localhost:3200",
    apex: "",
    local: true,
    customHostTenant: custom,
    memberSlugs: async () => ["elite"],
  };

  it("the console, workspace hosts and a verified custom domain of the active academy", async () => {
    for (const ok of ["https://console.academorix.com", "https://elite.academorix.com"])
      expect(await desktopOriginAllowedBy(production, ok, null), ok).toBe(true);
    expect(await desktopOriginAllowedBy(production, "https://portal.example.com", "ten_a")).toBe(
      true,
    );
    expect(
      await desktopOriginAllowedBy(staging, "https://staging.console.academorix.com", null),
    ).toBe(true);
    for (const ok of ["http://localhost:3200", "http://localhost:4200"])
      expect(await desktopOriginAllowedBy(local, ok, null), ok).toBe(true);
  });

  it("not the apex, the landing, our other hosts, another academy's domain or anything else", async () => {
    for (const bad of [
      undefined,
      "",
      "null",
      "https://academorix.com",
      "https://www.academorix.com",
      "https://auth.academorix.com",
      "https://ops.academorix.com",
      "https://api.academorix.com",
      "https://a.b.academorix.com",
      "https://console.academorix.com:8443",
      "http://console.academorix.com",
      "https://console.academorix.com/",
      "https://console.academorix.com.evil.example",
      "https://evilacademorix.com",
      "https://evil.example",
      "http://localhost:3200",
      "tauri://localhost",
      "academorix://auth",
    ])
      expect(await desktopOriginAllowedBy(production, bad, "ten_a"), String(bad)).toBe(false);
    // A workspace address counts only when it is one of the caller's own academies'.
    expect(await desktopOriginAllowedBy(production, "https://rival.academorix.com", "ten_a")).toBe(
      false,
    );
    expect(
      await desktopOriginAllowedBy(
        { ...production, memberSlugs: async () => [] },
        "https://elite.academorix.com",
        "ten_a",
      ),
    ).toBe(false);
    expect(
      await desktopOriginAllowedBy(
        { ...production, memberSlugs: () => Promise.reject(new Error("down")) },
        "https://elite.academorix.com",
        "ten_a",
      ),
    ).toBe(false);
    // A custom domain counts only for the academy it belongs to, and only when verified.
    expect(await desktopOriginAllowedBy(production, "https://portal.example.com", "ten_b")).toBe(
      false,
    );
    expect(await desktopOriginAllowedBy(production, "https://portal.example.com", null)).toBe(
      false,
    );
    expect(await desktopOriginAllowedBy(production, "https://other.example.com", "ten_a")).toBe(
      false,
    );
    expect(await desktopOriginAllowedBy(staging, "https://staging.academorix.com", "ten_a")).toBe(
      false,
    );
    expect(await desktopOriginAllowedBy(staging, "https://console.academorix.com", "ten_a")).toBe(
      false,
    );
    expect(
      await desktopOriginAllowedBy(
        { ...production, customHostTenant: () => Promise.reject(new Error("down")) },
        "https://portal.example.com",
        "ten_a",
      ),
    ).toBe(false);
  });
});

describe("POST /identity/desktop/authorize", () => {
  it("needs a signed-in session", async () => {
    const p = pkce();
    expect(
      await codeOf(identity.authorizeDesktop({ state: p.state, codeChallenge: p.challenge })),
    ).toBe("unauthenticated");
  });

  it("is not for a bearer, a JWT or a support session", async () => {
    const { token } = await person("dsa");
    const p = pkce();
    const req = { state: p.state, codeChallenge: p.challenge };
    const bearer = await resolveAuth({ authorization: `Bearer ${token}` });
    expect(await codeOf(identity.authorizeDesktop(req, { authData: bearer }))).toBe(
      "unauthenticated",
    );
    const cookie = await browser(token);
    expect(
      await codeOf(
        identity.authorizeDesktop(req, { authData: { ...cookie, sessionID: null, method: "jwt" } }),
      ),
    ).toBe("unauthenticated");
    expect(
      await codeOf(
        identity.authorizeDesktop(req, {
          authData: {
            ...cookie,
            actingFor: {
              operatorUserID: "usr_op",
              operatorName: "Op",
              grantID: "sag_x",
              grantScope: "account",
              sessionID: "ims_x",
              special: false,
              expiresAt: new Date(Date.now() + 60_000).toISOString(),
            },
          },
        }),
      ),
    ).toBe("permission_denied");
  });

  it("refuses a malformed state or challenge", async () => {
    const { token } = await person("dsb");
    const a = await browser(token);
    const p = pkce();
    for (const req of [
      { state: "short", codeChallenge: p.challenge },
      { state: p.state, codeChallenge: "short" },
      { state: `${p.state}!`, codeChallenge: p.challenge },
      { state: p.state, codeChallenge: `${p.challenge}=` },
    ])
      expect(await codeOf(identity.authorizeDesktop(req, { authData: a }))).toBe(
        "invalid_argument",
      );
  });

  it("stores only hashes, for 60 seconds", async () => {
    const { token } = await person("dsc");
    const m = await mint(token);
    const ttl = new Date(m.expiresAt).getTime() - Date.now();
    expect(ttl).toBeGreaterThan(0);
    expect(ttl).toBeLessThanOrEqual(DESKTOP_CODE_TTL_MS);
    const row = await db.queryRow<{ code_hash: string; state_hash: string; n: number }>`
      SELECT code_hash, state_hash,
        (SELECT count(*)::int FROM desktop_sign_in_codes
          WHERE code_hash = ${m.code} OR state_hash = ${m.state}) AS n
      FROM desktop_sign_in_codes WHERE code_hash = ${desktopHash(m.code)}`;
    expect(row?.state_hash).toBe(desktopHash(m.state));
    expect(row?.n).toBe(0);
  });

  it("an account with two-step verification must have proved a second factor, recently", async () => {
    const { token, uuid } = await person("dsd");
    await db.exec`UPDATE "user" SET "twoFactorEnabled" = true WHERE id = ${uuid}`;
    const p = pkce();
    const req = { state: p.state, codeChallenge: p.challenge };
    await expect(
      identity.authorizeDesktop(req, { authData: await browser(token) }),
    ).rejects.toMatchObject({ code: "permission_denied" });
    // A factor proved too long ago is not enough either.
    const old = new Date(Date.now() - DESKTOP_FRESH_MS - 60_000);
    await db.exec`
      UPDATE "session" SET "secondFactor" = 'totp', "secondFactorAt" = ${old} WHERE token = ${token}`;
    expect(await codeOf(identity.authorizeDesktop(req, { authData: await browser(token) }))).toBe(
      "permission_denied",
    );
    // What a sign-in with a code, a passkey sign-in or a step-up leaves on the session.
    await db.exec`UPDATE "session" SET "secondFactorAt" = now() WHERE token = ${token}`;
    const r = await identity.authorizeDesktop(req, { authData: await browser(token) });
    expect(r.code).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  it("an old sign-in must sign in again; a step-up never makes it recent", async () => {
    const { token, uuid } = await person("dse");
    const old = new Date(Date.now() - DESKTOP_FRESH_MS - 60_000);
    await db.exec`UPDATE "session" SET "createdAt" = ${old} WHERE token = ${token}`;
    const p = pkce();
    const req = { state: p.state, codeChallenge: p.challenge };
    expect(await codeOf(identity.authorizeDesktop(req, { authData: await browser(token) }))).toBe(
      "unauthenticated",
    );
    await db.exec`UPDATE "user" SET "twoFactorEnabled" = true WHERE id = ${uuid}`;
    await db.exec`
      UPDATE "session" SET "secondFactor" = 'totp', "secondFactorAt" = now() WHERE token = ${token}`;
    expect(await codeOf(identity.authorizeDesktop(req, { authData: await browser(token) }))).toBe(
      "unauthenticated",
    );
  });

  it("the window is the smaller of 24 hours and the academy's session lifetime", () => {
    expect(desktopFreshMs(720)).toBe(DESKTOP_FRESH_MS);
    expect(desktopFreshMs(24)).toBe(DESKTOP_FRESH_MS);
    expect(desktopFreshMs(12)).toBe(12 * 3_600_000);
    expect(desktopFreshMs(1)).toBe(3_600_000);
  });

  it("operators are refused, and so is anyone while the roster can't be reached", async () => {
    const { token, userId } = await person("dsg");
    const p = pkce();
    const req = { state: p.state, codeChallenge: p.challenge };
    const asked: string[] = [];
    desktopSignInDeps.isOperator = async (id) => {
      asked.push(id);
      return true;
    };
    expect(await codeOf(identity.authorizeDesktop(req, { authData: await browser(token) }))).toBe(
      "permission_denied",
    );
    expect(asked).toEqual([userId]);
    // The roster is asked directly: no answer is a refusal, never "not an operator".
    desktopSignInDeps.isOperator = () => Promise.reject(new Error("support is down"));
    expect(await codeOf(identity.authorizeDesktop(req, { authData: await browser(token) }))).toBe(
      "permission_denied",
    );
    // The flag the authHandler put on AuthData is not what decides.
    desktopSignInDeps.isOperator = async () => false;
    expect(
      await codeOf(
        identity.authorizeDesktop(req, {
          authData: { ...(await browser(token)), operator: true },
        }),
      ),
    ).toBe("ok");
    const none = await db.queryRow<{ n: number }>`
      SELECT count(*)::int AS n FROM desktop_sign_in_codes c
      JOIN "session" s ON s.id = c.session_id WHERE s.token = ${token}`;
    expect(none?.n).toBe(1);
  });

  it("the request's Origin must be a console page (the endpoint's own path, with a header)", async () => {
    const { token } = await person("dsh");
    const a = await browser(token);
    const p = pkce();
    const req = { state: p.state, codeChallenge: p.challenge };
    const consoleOrigin = new URL(envConfig().consoleUrl).origin;
    for (const bad of [
      undefined,
      "https://evil.example",
      "https://academorix.com",
      "https://www.academorix.com",
      "null",
      `${consoleOrigin}.evil.example`,
      "tauri://localhost",
    ])
      expect(await codeOf(authorizeDesktopFrom(a, req, bad)), String(bad)).toBe(
        "permission_denied",
      );
    // Nothing was minted for any of them.
    const none = await db.queryRow<{ n: number }>`
      SELECT count(*)::int AS n FROM desktop_sign_in_codes c
      JOIN "session" s ON s.id = c.session_id WHERE s.token = ${token}`;
    expect(none?.n).toBe(0);
    const ok = await authorizeDesktopFrom(a, req, consoleOrigin);
    expect(ok.code).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  it("is limited per member", async () => {
    const { token } = await person("dsf");
    const a = await browser(token);
    const p = pkce();
    const req = { state: p.state, codeChallenge: p.challenge };
    for (let i = 0; i < DESKTOP_AUTHORIZE_LIMIT.max; i++)
      await identity.authorizeDesktop(req, { authData: a });
    expect(await codeOf(identity.authorizeDesktop(req, { authData: a }))).toBe(
      "resource_exhausted",
    );
  });
});

describe("POST /identity/desktop/exchange", () => {
  let tenantId = "";
  let otherTenantId = "";

  beforeAll(async () => {
    const make = async (tag: string) =>
      (
        await tenancy.provisionTenant({
          businessType: "academy",
          brandColor: "#123456",
          reportingCurrency: "AED",
          sports: [],
          flags: {},
          scopeConfig: { enabled: ["academy", "team"] },
          accountId: null,
          accountName: "Desktop group",
          slug: testSlug(tag),
          name: "Desktop Academy",
        })
      ).tenantId;
    tenantId = await make("dsk");
    otherTenantId = await make("dso");
  });

  it("gives the app a session of its own: same person and academy, labelled, audited", async () => {
    const spy = vi.spyOn(auditRecorded, "publish");
    const { token, userId, uuid } = await person("dx1", tenantId);
    const web = await resolveAuth({ authorization: `Bearer ${token}` });
    const m = await mint(token);
    const out = await exchangeDesktopCode(
      { code: m.code, codeVerifier: m.verifier, state: m.state },
      APP_UA,
    );
    expect(out.token).not.toBe(token);
    const app = await resolveAuth({ authorization: `Bearer ${out.token}` });
    expect(app.userID).toBe(userId);
    expect(app.tenantID).toBe(tenantId);
    expect(app.method).toBe("bearer");
    expect(app.sessionID).not.toBe(web.sessionID);
    // Its own row, not a child of the browser's, with the app's label and a normal lifetime.
    const row = await db.queryRow<{
      userAgent: string;
      client: string | null;
      parentSessionId: string | null;
      customHost: string | null;
      secondFactorAt: Date | null;
      expiresAt: Date;
    }>`
      SELECT "userAgent", "client", "parentSessionId", "customHost", "secondFactorAt", "expiresAt"
      FROM "session" WHERE id = ${app.sessionID}`;
    expect(row?.client).toBe("desktop");
    expect(row?.parentSessionId).toBeNull();
    expect(row?.customHost).toBeNull();
    expect(row?.secondFactorAt).toBeNull();
    expect(deviceLabel(row?.userAgent).browser).toBe(DESKTOP_APP_LABEL);
    expect(new Date(row!.expiresAt).getTime()).toBeGreaterThan(Date.now() + 29 * 86_400_000);
    // Listed with the member's other sessions.
    const listed = await getAuth().api.listSessions({
      headers: new Headers({ authorization: `Bearer ${token}` }),
    });
    expect(listed.map((s) => s.id)).toContain(app.sessionID);
    // The sign-in history has it as the desktop app (the new-device alert path ran).
    const seen = await db.queryRow<{ browser: string | null }>`
      SELECT browser FROM sign_in_events WHERE user_id = ${uuid} AND session_id = ${app.sessionID}`;
    expect(seen?.browser).toBe(DESKTOP_APP_LABEL);
    // Audited with the person as the actor; ids only.
    const created = spy.mock.calls
      .map((c) => c[0])
      .find((e) => e.action === "desktop_session.created");
    expect(created).toMatchObject({
      tenantId,
      actor: { userId },
      target: { type: "desktop_session", id: app.sessionID },
    });
    expect(JSON.stringify(created)).not.toContain(out.token);
    spy.mockRestore();
  });

  it("a code works once", async () => {
    const { token } = await person("dx2");
    const m = await mint(token);
    const req = { code: m.code, codeVerifier: m.verifier, state: m.state };
    expect(await codeOf(exchangeDesktopCode(req, APP_UA))).toBe("ok");
    expect(await codeOf(exchangeDesktopCode(req, APP_UA))).toBe("permission_denied");
  });

  it("a wrong verifier is refused and burns the code", async () => {
    const { token } = await person("dx3");
    const m = await mint(token);
    expect(
      await codeOf(
        exchangeDesktopCode(
          { code: m.code, codeVerifier: pkce().verifier, state: m.state },
          APP_UA,
        ),
      ),
    ).toBe("permission_denied");
    expect(
      await codeOf(
        exchangeDesktopCode({ code: m.code, codeVerifier: m.verifier, state: m.state }, APP_UA),
      ),
    ).toBe("permission_denied");
  });

  it("a wrong state is refused and burns the code", async () => {
    const { token } = await person("dx4");
    const m = await mint(token);
    expect(
      await codeOf(
        exchangeDesktopCode(
          { code: m.code, codeVerifier: m.verifier, state: pkce().state },
          APP_UA,
        ),
      ),
    ).toBe("permission_denied");
    expect(
      await codeOf(
        exchangeDesktopCode({ code: m.code, codeVerifier: m.verifier, state: m.state }, APP_UA),
      ),
    ).toBe("permission_denied");
  });

  it("an expired code, an unknown code and a malformed request get the same refusal", async () => {
    const { token } = await person("dx5");
    const m = await mint(token);
    await db.exec`
      UPDATE desktop_sign_in_codes SET expires_at = now() - interval '1 second'
      WHERE code_hash = ${desktopHash(m.code)}`;
    const answers = [
      await codeOf(
        exchangeDesktopCode({ code: m.code, codeVerifier: m.verifier, state: m.state }, APP_UA),
      ),
      await codeOf(
        exchangeDesktopCode(
          { code: randomBytes(32).toString("base64url"), codeVerifier: m.verifier, state: m.state },
          APP_UA,
        ),
      ),
      await codeOf(exchangeDesktopCode({ code: "x", codeVerifier: "y", state: "z" }, APP_UA)),
      await codeOf(
        identity.exchangeDesktop({ code: m.code, codeVerifier: m.verifier, state: m.state }),
      ),
    ];
    expect(new Set(answers)).toEqual(new Set(["permission_denied"]));
  });

  it("a code dies with the browser session that minted it", async () => {
    const { token } = await person("dx6");
    const m = await mint(token);
    await getAuth().api.signOut({ headers: new Headers({ authorization: `Bearer ${token}` }) });
    expect(
      await codeOf(
        exchangeDesktopCode({ code: m.code, codeVerifier: m.verifier, state: m.state }, APP_UA),
      ),
    ).toBe("permission_denied");
  });

  it("signing out of the browser leaves the app signed in; the factor travels, its time doesn't", async () => {
    const { token, uuid } = await person("dx7");
    await db.exec`UPDATE "user" SET "twoFactorEnabled" = true WHERE id = ${uuid}`;
    await db.exec`
      UPDATE "session" SET "secondFactor" = 'totp', "secondFactorAt" = now() WHERE token = ${token}`;
    const m = await mint(token);
    const out = await exchangeDesktopCode(
      { code: m.code, codeVerifier: m.verifier, state: m.state },
      APP_UA,
    );
    await getAuth().api.signOut({ headers: new Headers({ authorization: `Bearer ${token}` }) });
    const app = await resolveAuth({ authorization: `Bearer ${out.token}` });
    expect(app.secondFactor).toBe("totp");
    expect(app.secondFactorAt ?? null).toBeNull();
  });

  it("the academy is the browser's, never the request's, and only while still a member", async () => {
    // Tenant isolation: a member of one academy never gets a session inside another.
    const { token, userId, uuid } = await person("dx8", tenantId);
    const m = await mint(token);
    const row = await db.queryRow<{ tenant_id: string | null }>`
      SELECT tenant_id FROM desktop_sign_in_codes WHERE code_hash = ${desktopHash(m.code)}`;
    expect(row?.tenant_id).toBe(tenantId);
    // A code row naming an academy the person does not belong to (as if tampered with).
    await db.exec`
      UPDATE desktop_sign_in_codes SET tenant_id = ${otherTenantId}
      WHERE code_hash = ${desktopHash(m.code)}`;
    const out = await exchangeDesktopCode(
      { code: m.code, codeVerifier: m.verifier, state: m.state },
      APP_UA,
    );
    const app = await resolveAuth({ authorization: `Bearer ${out.token}` });
    expect(app.userID).toBe(userId);
    expect(app.tenantID).toBeNull();
    expect(app.grants).toEqual([]);
    const stored = await db.queryRow<{ t: string | null }>`
      SELECT "activeTenantId" AS t FROM "session" WHERE id = ${app.sessionID} AND "userId" = ${uuid}`;
    expect(stored?.t).toBeNull();
  });

  it("an account deleted in the meantime gets no session", async () => {
    const { token, uuid } = await person("dx9");
    const m = await mint(token);
    await db.exec`UPDATE "user" SET "deletion_requested_at" = now() WHERE id = ${uuid}`;
    expect(
      await codeOf(
        exchangeDesktopCode({ code: m.code, codeVerifier: m.verifier, state: m.state }, APP_UA),
      ),
    ).toBe("permission_denied");
  });

  it("two exchanges of one code at the same moment: exactly one gets a session", async () => {
    const { token, uuid } = await person("dxa");
    const m = await mint(token);
    const req = { code: m.code, codeVerifier: m.verifier, state: m.state };
    const answers = await Promise.all([
      codeOf(exchangeDesktopCode(req, APP_UA)),
      codeOf(exchangeDesktopCode(req, APP_UA)),
    ]);
    expect(answers.sort()).toEqual(["ok", "permission_denied"]);
    const n = await db.queryRow<{ n: number }>`
      SELECT count(*)::int AS n FROM "session" WHERE "userId" = ${uuid} AND "client" = 'desktop'`;
    expect(n?.n).toBe(1);
  });

  it("the app's session is as old as the browser sign-in, so the academy's lifetime ends it on time", async () => {
    // An academy that allows sessions 12 hours.
    const t = await tenancy.provisionTenant({
      businessType: "academy",
      brandColor: "#123456",
      reportingCurrency: "AED",
      sports: [],
      flags: {},
      scopeConfig: { enabled: ["academy", "team"] },
      accountId: null,
      accountName: "Desktop group",
      slug: testSlug("dxc"),
      name: "Strict Academy",
    });
    await settings.putValue(
      { idempotencyKey: idem(), scope: "tenant", key: "security.session.maxAgeHours", value: 12 },
      { authData: authAs({ tenantID: t.tenantId, grants: [grant("owner", t.rootPath)] }) },
    );
    const { token } = await person("dxb", t.tenantId);
    // The browser signed in 11 hours ago.
    const signedIn = new Date(Date.now() - 11 * 3_600_000);
    await db.exec`UPDATE "session" SET "createdAt" = ${signedIn} WHERE token = ${token}`;
    const m = await mint(token);
    const out = await exchangeDesktopCode(
      { code: m.code, codeVerifier: m.verifier, state: m.state },
      APP_UA,
    );
    const row = await db.queryRow<{ createdAt: Date }>`
      SELECT "createdAt" FROM "session" WHERE token = ${out.token}`;
    expect(new Date(row!.createdAt).getTime()).toBe(signedIn.getTime());
    expect((await resolveAuth({ authorization: `Bearer ${out.token}` })).tenantID).toBe(t.tenantId);
    // 12 hours after the BROWSER sign-in (an hour and a bit from now) the app's session is over in
    // that academy: its own lifetime applies while it is the academy in use (ACA-2778), and the
    // app is sent to its sign-in. The platform's lifetime still ends the session everywhere.
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(signedIn.getTime() + 12 * 3_600_000 - 60_000);
    const inTime = await resolveAuth({ authorization: `Bearer ${out.token}` });
    vi.setSystemTime(signedIn.getTime() + 12 * 3_600_000 + 60_000);
    const lapsed = await resolveAuth({ authorization: `Bearer ${out.token}` });
    vi.useRealTimers();
    expect(inTime.tenantID).toBe(t.tenantId);
    expect(lapsed.tenantID).toBeNull();
    expect(lapsed.realmSignInRequired).toEqual({ kind: "academy", id: t.tenantId });
    // And a sign-in older than that lifetime cannot mint at all, though it is under 24 hours.
    const late = await person("dxd", t.tenantId);
    await db.exec`
      UPDATE "session" SET "createdAt" = ${new Date(Date.now() - 12 * 3_600_000 - 60_000)}
      WHERE token = ${late.token}`;
    const p = pkce();
    // Presented as a cookie it is already past the lifetime: the authHandler refuses it.
    await expect(
      (async () =>
        identity.authorizeDesktop(
          { state: p.state, codeChallenge: p.challenge },
          { authData: await browser(late.token) },
        ))(),
    ).rejects.toBeTruthy();
  });

  it("a session signed in on a custom domain: the app's ends when the academy removes the domain", async () => {
    const host = `${testSlug("portal")}.example.com`;
    const { token, uuid } = await person("dxe", tenantId);
    // The custom domain's own session: a child of the sign-in host's, as the exchange makes it.
    const childToken = randomBytes(24).toString("base64url");
    await db.exec`
      INSERT INTO "session" (id, "expiresAt", token, "createdAt", "updatedAt", "ipAddress", "userAgent",
        "userId", "activeTenantId", "customHost", "parentSessionId")
      SELECT ${uuidv7()}, p."expiresAt", ${childToken}, now(), now(), NULL, 'academorix-custom-host',
        p."userId", ${tenantId}, ${host}, p.id
      FROM "session" p WHERE p.token = ${token}`;
    const parent = await db.queryRow<{ createdAt: Date }>`
      SELECT "createdAt" FROM "session" WHERE token = ${token}`;
    const m = await mint(childToken);
    const out = await exchangeDesktopCode(
      { code: m.code, codeVerifier: m.verifier, state: m.state },
      APP_UA,
    );
    const row = await db.queryRow<{ customHost: string | null; createdAt: Date }>`
      SELECT "customHost", "createdAt" FROM "session" WHERE token = ${out.token}`;
    expect(row?.customHost).toBe(host);
    // Its age is the sign-in's, not the custom-domain session's.
    expect(new Date(row!.createdAt).getTime()).toBe(new Date(parent!.createdAt).getTime());
    const app = await resolveAuth({ authorization: `Bearer ${out.token}` });
    expect(app.tenantID).toBe(tenantId);
    // The app switched academy since: it still goes with the domain.
    await db.exec`UPDATE "session" SET "activeTenantId" = NULL WHERE token = ${out.token}`;
    await onCustomDomainRemoved({ hostname: host, tenantId });
    await expect(resolveAuth({ authorization: `Bearer ${out.token}` })).rejects.toBeTruthy();
    // The sign-in host's own session is untouched.
    expect((await resolveAuth({ authorization: `Bearer ${token}` })).userID).toBeTruthy();
    const left = await db.queryRow<{ n: number }>`
      SELECT count(*)::int AS n FROM "session" WHERE "userId" = ${uuid} AND "customHost" = ${host}`;
    expect(left?.n).toBe(0);
  });

  it("the member is told at every exchange, known device or not", async () => {
    const { token, uuid } = await person("dxg");
    await db.exec`UPDATE "user" SET "emailVerified" = true WHERE id = ${uuid}`;
    const told: { id: string; userId: string; userAgent?: string | null }[] = [];
    desktopSignInDeps.alert = async (session) => {
      told.push(session);
      return realDeps.alert(session);
    };
    const signIn = async () => {
      const m = await mint(token);
      const out = await exchangeDesktopCode(
        { code: m.code, codeVerifier: m.verifier, state: m.state },
        APP_UA,
      );
      return (await resolveAuth({ authorization: `Bearer ${out.token}` })).sessionID;
    };
    const first = await signIn();
    // The same kind of device again: its label is known, and the member is still told.
    const second = await signIn();
    expect(told.map((t) => t.id)).toEqual([first, second]);
    expect(told.every((t) => t.userId === uuid && t.userAgent === APP_UA)).toBe(true);
    // A refused exchange tells nobody.
    const m = await mint(token);
    await codeOf(
      exchangeDesktopCode({ code: m.code, codeVerifier: pkce().verifier, state: m.state }, APP_UA),
    );
    expect(told).toHaveLength(2);
    // The mail itself: sent for a verified address, never for an unverified one.
    expect(await sendSignInAlert({ id: "s-known", userId: uuid, userAgent: APP_UA })).toBe(
      "alerted",
    );
    await db.exec`UPDATE "user" SET "emailVerified" = false WHERE id = ${uuid}`;
    expect(await sendSignInAlert({ id: "s-unverified", userId: uuid, userAgent: APP_UA })).toBe(
      "skipped",
    );
  });

  it("someone on the operator roster by the exchange, or an unreachable roster, gets no session", async () => {
    const { token, uuid } = await person("dxh");
    const count = async () =>
      (
        await db.queryRow<{ n: number }>`
          SELECT count(*)::int AS n FROM "session" WHERE "userId" = ${uuid} AND "client" = 'desktop'`
      )?.n;
    const first = await mint(token);
    desktopSignInDeps.isOperator = async () => true;
    expect(
      await codeOf(
        exchangeDesktopCode(
          { code: first.code, codeVerifier: first.verifier, state: first.state },
          APP_UA,
        ),
      ),
    ).toBe("permission_denied");
    desktopSignInDeps.isOperator = realDeps.isOperator;
    const second = await mint(token);
    desktopSignInDeps.isOperator = () => Promise.reject(new Error("support is down"));
    expect(
      await codeOf(
        exchangeDesktopCode(
          { code: second.code, codeVerifier: second.verifier, state: second.state },
          APP_UA,
        ),
      ),
    ).toBe("permission_denied");
    expect(await count()).toBe(0);
    // The codes were burnt all the same.
    desktopSignInDeps.isOperator = realDeps.isOperator;
    expect(
      await codeOf(
        exchangeDesktopCode(
          { code: second.code, codeVerifier: second.verifier, state: second.state },
          APP_UA,
        ),
      ),
    ).toBe("permission_denied");
  });

  it("is limited per network", async () => {
    const ip = `203.0.113.${Math.floor(Math.random() * 250) + 1}`;
    for (let i = 0; i < DESKTOP_EXCHANGE_LIMIT.max; i++)
      expect((await consume(signupAttempts, DESKTOP_EXCHANGE_LIMIT, ip)).allowed).toBe(true);
    expect((await consume(signupAttempts, DESKTOP_EXCHANGE_LIMIT, ip)).allowed).toBe(false);
  });
});

describe("ending the desktop session", () => {
  let tenantId = "";

  beforeAll(async () => {
    ({ tenantId } = await tenancy.provisionTenant({
      businessType: "academy",
      brandColor: "#123456",
      reportingCurrency: "AED",
      sports: [],
      flags: {},
      scopeConfig: { enabled: ["academy", "team"] },
      accountId: null,
      accountName: "Desktop group",
      slug: testSlug("dse"),
      name: "Desktop Academy",
    }));
  });

  async function appSession(tag: string) {
    const p = await person(tag, tenantId);
    const m = await mint(p.token);
    const out = await exchangeDesktopCode(
      { code: m.code, codeVerifier: m.verifier, state: m.state },
      APP_UA,
    );
    return { ...p, appToken: out.token };
  }

  it("sign-out in the app deletes its session and is audited; the browser's stays", async () => {
    const spy = vi.spyOn(auditRecorded, "publish");
    const s = await appSession("de1");
    const app = await resolveAuth({ authorization: `Bearer ${s.appToken}` });
    await identity.signOutDesktop({ authData: app });
    await expect(resolveAuth({ authorization: `Bearer ${s.appToken}` })).rejects.toBeTruthy();
    expect((await resolveAuth({ authorization: `Bearer ${s.token}` })).userID).toBe(s.userId);
    const revoked = spy.mock.calls
      .map((c) => c[0])
      .find((e) => e.action === "desktop_session.revoked");
    expect(revoked).toMatchObject({
      tenantId,
      actor: { userId: s.userId },
      target: { type: "desktop_session", id: app.sessionID },
    });
    spy.mockRestore();
  });

  it("the browser's cookie session cannot be ended through the app's endpoint", async () => {
    const s = await appSession("de2");
    expect(await codeOf(identity.signOutDesktop({ authData: await browser(s.token) }))).toBe(
      "failed_precondition",
    );
  });

  it("a bearer session that is not the desktop app's is not ended here", async () => {
    const s = await appSession("de5");
    // The mobile app's kind of session: a bearer, without the desktop marker.
    const phone = await resolveAuth({ authorization: `Bearer ${s.token}` });
    expect(await codeOf(identity.signOutDesktop({ authData: phone }))).toBe("failed_precondition");
    expect((await resolveAuth({ authorization: `Bearer ${s.token}` })).userID).toBe(s.userId);
  });

  it("revoking it from the list of sessions ends it", async () => {
    const s = await appSession("de3");
    await getAuth().api.revokeSession({
      headers: new Headers({ authorization: `Bearer ${s.token}` }),
      body: { token: s.appToken },
    });
    await expect(resolveAuth({ authorization: `Bearer ${s.appToken}` })).rejects.toBeTruthy();
  });

  it("a password reset ends it", async () => {
    const s = await appSession("de6");
    await db.exec`UPDATE "user" SET "emailVerified" = true WHERE id = ${s.uuid}`;
    await identity.forgotPassword({ email: s.email, locale: "en" });
    const link = devOutboxEntry(s.email);
    expect(link?.kind).toBe("reset_password");
    const token = new URLSearchParams(new URL(link!.url).hash.slice(1)).get("token")!;
    await identity.resetPassword({
      token,
      newPassword: `${randomBytes(18).toString("base64url")} long passphrase`,
    });
    await expect(resolveAuth({ authorization: `Bearer ${s.appToken}` })).rejects.toBeTruthy();
  });

  it("deleting the account ends it", async () => {
    // A member who owns no academy (an owner must hand the academy over first).
    const p = await person("de7");
    const m = await mint(p.token);
    const out = await exchangeDesktopCode(
      { code: m.code, codeVerifier: m.verifier, state: m.state },
      APP_UA,
    );
    await identity.requestDeletion(
      { idempotencyKey: idem() },
      { authData: await resolveAuth({ authorization: `Bearer ${p.token}` }) },
    );
    await expect(resolveAuth({ authorization: `Bearer ${out.token}` })).rejects.toBeTruthy();
  });

  it("removing the member from the academy takes the academy out of the app's session", async () => {
    const s = await appSession("de8");
    expect((await resolveAuth({ authorization: `Bearer ${s.appToken}` })).tenantID).toBe(tenantId);
    // memberships is under row-level security (the row's user or the active tenant): withGlobal's
    // confined role matches no row, so update it as the member.
    await withUser(toPublicId("user", s.uuid), (em) =>
      em.execute(
        `UPDATE memberships SET status = 'removed' WHERE user_id::text = ? AND tenant_id::text = ?`,
        [s.uuid, fromPublicId("tenant", tenantId)],
      ),
    );
    const app = await resolveAuth({ authorization: `Bearer ${s.appToken}` });
    expect(app.tenantID).toBeNull();
    expect(app.grants).toEqual([]);
    expect(app.permissions).toEqual([]);
  });

  it("sign out everywhere ends it", async () => {
    const s = await appSession("de4");
    await getAuth().api.revokeSessions({
      headers: new Headers({ authorization: `Bearer ${s.token}` }),
    });
    await expect(resolveAuth({ authorization: `Bearer ${s.appToken}` })).rejects.toBeTruthy();
  });
});
