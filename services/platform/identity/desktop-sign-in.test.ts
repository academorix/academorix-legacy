import { createHash, randomBytes } from "node:crypto";

import { fromPublicId } from "@academorix/db";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { identity, tenancy } from "~encore/clients";

import type { AuthData } from "../../lib/auth-data";
import { consume } from "../../lib/rate-limit";
import { idem, testSlug } from "../../lib/testing";
import { auditRecorded } from "../audit/events";
import { resolveAuth } from "./auth";
import { getAuth } from "./better-auth";
import { signupAttempts } from "./cache";
import { db } from "./db";
import {
  DESKTOP_AUTHORIZE_LIMIT,
  DESKTOP_CODE_TTL_MS,
  DESKTOP_EXCHANGE_LIMIT,
  DESKTOP_FRESH_MS,
  DESKTOP_USER_AGENT,
  desktopHash,
  desktopUserAgent,
  desktopVerifierMatches,
  exchangeDesktopCode,
} from "./desktop-sign-in";
import { deviceLabel, DESKTOP_APP_LABEL } from "./sign-in-alert";

/*
 * Desktop sign-in through the system browser (backlog 3D.4). The browser's session mints a
 * one-time code bound to the app's PKCE challenge and state; the app exchanges it for a session
 * of its own. Every credential here is made per run; nothing is a fixed value in a file.
 */

const password = randomBytes(18).toString("base64url");
const APP_UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AcademorixDesktop/1.2.3";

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

/** A signed-in person; `tenantId` makes them a member with that academy active. */
async function person(tag: string, tenantId?: string) {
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
  const token = (await getAuth().api.signInEmail({ body: { email, password } })).token;
  if (tenantId)
    await identity.switchTenant(
      { idempotencyKey: idem(), tenantId },
      { authData: await resolveAuth({ authorization: `Bearer ${token}` }) },
    );
  return { token, userId: user.userId, uuid: fromPublicId("user", user.userId) };
}

/** The browser's AuthData: the same session, presented as its cookie. */
async function browser(token: string): Promise<AuthData> {
  return { ...(await resolveAuth({ authorization: `Bearer ${token}` })), method: "session_cookie" };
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

describe("POST /identity/desktop/authorize", () => {
  it("needs a signed-in session", async () => {
    const p = pkce();
    expect(
      await codeOf(identity.authorizeDesktop({ state: p.state, codeChallenge: p.challenge })),
    ).toBe("unauthenticated");
  });

  it("is only for the browser's cookie session: not a bearer, not a support session", async () => {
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

  it("an account with two-step verification must have proved a second factor", async () => {
    const { token, uuid } = await person("dsd");
    await db.exec`UPDATE "user" SET "twoFactorEnabled" = true WHERE id = ${uuid}`;
    const p = pkce();
    const req = { state: p.state, codeChallenge: p.challenge };
    await expect(
      identity.authorizeDesktop(req, { authData: await browser(token) }),
    ).rejects.toMatchObject({ code: "permission_denied" });
    // What a sign-in with a code, a passkey sign-in or a step-up leaves on the session.
    await db.exec`
      UPDATE "session" SET "secondFactor" = 'totp', "secondFactorAt" = now() WHERE token = ${token}`;
    const r = await identity.authorizeDesktop(req, { authData: await browser(token) });
    expect(r.code).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  it("an old sign-in must sign in again; a recent second-factor proof counts as recent", async () => {
    const { token } = await person("dse");
    const old = new Date(Date.now() - DESKTOP_FRESH_MS - 60_000);
    await db.exec`UPDATE "session" SET "createdAt" = ${old} WHERE token = ${token}`;
    const p = pkce();
    const req = { state: p.state, codeChallenge: p.challenge };
    expect(await codeOf(identity.authorizeDesktop(req, { authData: await browser(token) }))).toBe(
      "unauthenticated",
    );
    await db.exec`UPDATE "session" SET "secondFactorAt" = now() WHERE token = ${token}`;
    expect(await codeOf(identity.authorizeDesktop(req, { authData: await browser(token) }))).toBe(
      "ok",
    );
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
      parentSessionId: string | null;
      secondFactorAt: Date | null;
      expiresAt: Date;
    }>`
      SELECT "userAgent", "parentSessionId", "secondFactorAt", "expiresAt"
      FROM "session" WHERE id = ${app.sessionID}`;
    expect(row?.parentSessionId).toBeNull();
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

  it("sign out everywhere ends it", async () => {
    const s = await appSession("de4");
    await getAuth().api.revokeSessions({
      headers: new Headers({ authorization: `Bearer ${s.token}` }),
    });
    await expect(resolveAuth({ authorization: `Bearer ${s.appToken}` })).rejects.toBeTruthy();
  });
});
