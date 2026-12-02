import { randomBytes } from "node:crypto";
import { createServer, request as httpRequest } from "node:http";

import { defaultSignInPolicy } from "@academorix/domain";
import { fromPublicId } from "@academorix/db";
import { afterEach, describe, expect, it, vi } from "vitest";
import { identity, tenancy } from "~encore/clients";

import { idem, testSlug } from "../../../../../../platform/service-kit/testing";
import { serveAuthMount } from "../actions/api.action";
import { resolveAuth } from "../services/auth.service";
import { translatedAnswer } from "../actions/auth-translate";
import { getAuth } from "../services/better-auth.service";
import { db } from "../../../database/database";
import { verifyAccessJwt } from "../services/jwks.service";
import { OPERATOR_SESSION_DEFAULTS } from "../../operator/services/operator-session.service";
import { judgeRealmSession } from "../services/realm-policy.service";
import {
  OPERATOR_ABSOLUTE_HOURS,
  OPERATOR_IDLE_MINUTES,
  hashRefreshToken,
  reuseAlertDedupe,
} from "../actions/refresh-token-rule";
import {
  familyLiveForSession,
  forgetLiveFamily,
  refreshTokenPorts,
  revokeRefreshFamily,
  rotateRefreshToken,
  startRefreshFamily,
  translatedSessionOf,
  type TokenPair,
} from "../actions/refresh-token-store";
import { refreshRotationGate } from "../actions/refresh-tokens";
import { judgeSessionIdle, sessionCredentialGate, sessionIdleGate } from "../actions/session-idle";

/*
 * ACA-2783: session tokens hardened, against the test database (Encore test; written, run by the
 * suite). Every credential is made per run; nothing is a fixed value in a file.
 */

const password = randomBytes(18).toString("base64url");
const PHONE = "Academorix/1.4.0 CFNetwork/1568.200.51 Darwin/24.1.0";
const CHROME =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36";
const DAY = 86_400_000;

const realPorts = { ...refreshTokenPorts };
const realRotationFlag = refreshRotationGate.flag;
const realIdleFlag = sessionIdleGate.flag;
afterEach(() => {
  Object.assign(refreshTokenPorts, realPorts);
  refreshRotationGate.flag = realRotationFlag;
  sessionIdleGate.flag = realIdleFlag;
  forgetLiveFamily();
  vi.useRealTimers();
});

const codeOf = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return e instanceof Error && "code" in e ? String(e.code) : String(e);
  }
};

/** The session cookie in a sign-in's answer: its exact name and its raw (signed, encoded) value. */
function sessionCookieOf(setCookies: string[]): { name: string; raw: string } {
  for (const c of setCookies) {
    const pair = c.split(";")[0] ?? "";
    const at = pair.indexOf("=");
    const name = pair.slice(0, at).trim();
    if (at > 0 && name.endsWith("session_token")) return { name, raw: pair.slice(at + 1) };
  }
  throw new Error("no session cookie");
}

/** A person signed in from `userAgent` (the phone app by default); `tenantId` makes them a member. */
async function person(tag: string, userAgent: string = PHONE, tenantId?: string) {
  const email = `${testSlug(tag)}@example.test`;
  const user = await identity.createUser({
    email,
    name: "Rana Rotate",
    password,
    givenName: "Rana",
    familyName: "Rotate",
  });
  if (tenantId)
    await identity.addMembership({ userId: user.userId, tenantId, personas: ["family"] });
  const signedIn = await getAuth().api.signInEmail({
    body: { email, password },
    headers: new Headers({ "user-agent": userAgent }),
    returnHeaders: true,
  });
  const token = signedIn.response.token;
  const row = await db.queryRow<{ id: string }>`SELECT id FROM "session" WHERE token = ${token}`;
  if (!row) throw new Error("no session");
  return {
    token,
    /** The session cookie exactly as Better Auth set it (its name, its signed value). */
    cookie: sessionCookieOf(signedIn.headers.getSetCookie()),
    email,
    userId: user.userId,
    uuid: fromPublicId("user", user.userId),
    sessionId: row.id,
  };
}

const bearerFacts = { method: "bearer", impersonated: false, realmKind: null };

async function started(tag: string, userAgent = PHONE) {
  const p = await person(tag, userAgent);
  const out = await startRefreshFamily(p.sessionId, p.uuid, bearerFacts);
  if (typeof out === "string") throw new Error(`start refused: ${out}`);
  return { ...p, pair: out };
}

const rotated = async (token: string): Promise<TokenPair> => {
  const out = await rotateRefreshToken(token);
  if (out.kind !== "rotated") throw new Error(`refresh refused: ${out.kind}`);
  return out.pair;
};

async function familyOf(sessionId: string) {
  return db.queryRow<{
    id: string;
    ended_at: Date | null;
    ended_reason: string | null;
    session_id: string;
  }>`
    SELECT id, ended_at, ended_reason, session_id FROM refresh_families
    WHERE session_id = ${sessionId} ORDER BY created_at DESC LIMIT 1`;
}

const sessionExists = async (id: string) =>
  !!(await db.queryRow<{ id: string }>`SELECT id FROM "session" WHERE id = ${id}`);

async function events(userId: string, action: string) {
  const r = await db.queryRow<{ n: number }>`
    SELECT count(*)::int AS n FROM security_events
    WHERE action = ${action} AND (subject_id = ${userId} OR actor_id = ${userId})`;
  return r?.n ?? 0;
}

describe("start: the app trades its session token for a family", () => {
  it("answers a ten-minute access JWT and a refresh token; the session token stops working", async () => {
    const p = await started("rt-start");
    const claims = await verifyAccessJwt(p.pair.accessToken);
    expect(claims?.rot).toBe(true);
    expect(claims?.sid).toBe(p.sessionId);
    expect(claims?.sub).toBe(p.uuid);
    const life = Date.parse(p.pair.accessExpiresAt) - Date.now();
    expect(life).toBeGreaterThan(9 * 60_000);
    expect(life).toBeLessThanOrEqual(10 * 60_000 + 5_000);
    expect(p.pair.refreshToken.startsWith("amr_")).toBe(true);
    // Only the hash is stored.
    const row = await db.queryRow<{ n: number }>`
      SELECT count(*)::int AS n FROM refresh_tokens WHERE token_hash = ${hashRefreshToken(p.pair.refreshToken)}`;
    expect(row?.n).toBe(1);
    const leak = await db.queryRow<{ n: number }>`
      SELECT count(*)::int AS n FROM refresh_tokens WHERE token_hash = ${p.pair.refreshToken}`;
    expect(leak?.n).toBe(0);
    // The access JWT authenticates; the session token no longer does, as a bearer or a cookie.
    const a = await resolveAuth({ authorization: `Bearer ${p.pair.accessToken}` });
    expect(a.method).toBe("jwt");
    expect(a.sessionRef).toBe(p.sessionId);
    expect(await codeOf(resolveAuth({ authorization: `Bearer ${p.token}` }))).toBe(
      "unauthenticated",
    );
    const cookie = `${p.cookie.name}=${p.cookie.raw}`;
    expect(await codeOf(resolveAuth({ cookie }))).toBe("unauthenticated");
    expect(await sessionCredentialGate({ authorization: `Bearer ${p.token}` })).toBe("refuse");
    expect(await sessionCredentialGate({ cookie })).toBe("refuse");
  });

  it("the endpoint: on with the flag, refused (value-free) when it is off; the session is untouched", async () => {
    const p = await person("rt-flag");
    refreshRotationGate.flag = async () => false;
    const a = await resolveAuth({ authorization: `Bearer ${p.token}` });
    expect(await codeOf(identity.startTokens({ authData: a }))).toBe("failed_precondition");
    const still = await resolveAuth({ authorization: `Bearer ${p.token}` });
    expect(still.method).toBe("bearer");
    refreshRotationGate.flag = async () => true;
    const pair = await identity.startTokens({ authData: still });
    expect(pair.refreshToken.startsWith("amr_")).toBe(true);
  });

  it("never a browser session, a JWT, an unmarked bearer, or twice", async () => {
    refreshRotationGate.flag = async () => true;
    const web = await person("rt-web", CHROME);
    // A browser's session (no app marker), even presented as a bearer.
    expect(await startRefreshFamily(web.sessionId, web.uuid, bearerFacts)).toBe("not_app_session");
    expect(
      await startRefreshFamily(web.sessionId, web.uuid, {
        ...bearerFacts,
        method: "session_cookie",
      }),
    ).toBe("not_bearer");
    const app = await started("rt-twice");
    // Its JWT can't start another; nor can the bound session again.
    const viaJwt = await resolveAuth({ authorization: `Bearer ${app.pair.accessToken}` });
    expect(await codeOf(identity.startTokens({ authData: viaJwt }))).toBe("failed_precondition");
    expect(await startRefreshFamily(app.sessionId, app.uuid, bearerFacts)).toBe("already_bound");
    // A support session.
    expect(
      await startRefreshFamily(app.sessionId, app.uuid, { ...bearerFacts, impersonated: true }),
    ).toBe("support_session");
    // Another person's session id never starts for the caller.
    const other = await person("rt-other");
    expect(await startRefreshFamily(other.sessionId, app.uuid, bearerFacts)).toBe("not_bearer");
  });

  it("a mint that fails undoes the bind: the app keeps its session token", async () => {
    const p = await person("rt-mintfail");
    refreshTokenPorts.mint = async () => null;
    expect(await startRefreshFamily(p.sessionId, p.uuid, bearerFacts)).toBe("not_bearer");
    expect((await resolveAuth({ authorization: `Bearer ${p.token}` })).method).toBe("bearer");
    expect(await familyOf(p.sessionId)).toBeNull();
  });
});

describe("rotation", () => {
  it("each refresh spends the token and answers a new pair of the same family", async () => {
    const p = await started("rt-rotate");
    const second = await rotated(p.pair.refreshToken);
    expect(second.refreshToken).not.toBe(p.pair.refreshToken);
    const third = await rotated(second.refreshToken);
    const gens = await db.query<{ generation: number; used: boolean }>`
      SELECT generation, used_at IS NOT NULL AS used FROM refresh_tokens t
      JOIN refresh_families f ON f.id = t.family_id
      WHERE f.session_id = ${p.sessionId} ORDER BY generation`;
    const rows: { generation: number; used: boolean }[] = [];
    for await (const r of gens) rows.push(r);
    expect(rows).toEqual([
      { generation: 1, used: true },
      { generation: 2, used: true },
      { generation: 3, used: false },
    ]);
    const a = await resolveAuth({ authorization: `Bearer ${third.accessToken}` });
    expect(a.userID).toBe(p.userId);
  });

  it("the academy comes from the session, never from the client", async () => {
    const { tenantId } = await tenancy.provisionTenant({
      businessType: "academy",
      brandColor: "#123456",
      reportingCurrency: "AED",
      sports: [],
      flags: {},
      scopeConfig: { enabled: ["academy", "team"] },
      accountId: null,
      accountName: "Rotate group",
      slug: testSlug("rt-ten"),
      name: "Rotate Academy",
    });
    const t = { id: tenantId };
    const p = await person("rt-tenant", PHONE, t.id);
    await identity.switchTenant(
      { idempotencyKey: idem(), tenantId: t.id },
      { authData: await resolveAuth({ authorization: `Bearer ${p.token}` }) },
    );
    const out = await startRefreshFamily(p.sessionId, p.uuid, bearerFacts);
    if (typeof out === "string") throw new Error(out);
    expect((await verifyAccessJwt(out.accessToken))?.activeTenantId).toBe(t.id);
    const next = await rotated(out.refreshToken);
    const a = await resolveAuth({ authorization: `Bearer ${next.accessToken}` });
    expect(a.tenantID).toBe(t.id);
    // Another person's refresh token never names this person.
    const q = await started("rt-tenant-other");
    const theirs = await rotated(q.pair.refreshToken);
    expect((await verifyAccessJwt(theirs.accessToken))?.sub).toBe(q.uuid);
    expect(
      (await resolveAuth({ authorization: `Bearer ${theirs.accessToken}` })).tenantID,
    ).toBeNull();
  });

  it("a mint that fails spends nothing: the same token works on the next try", async () => {
    const p = await started("rt-retry");
    refreshTokenPorts.mint = async () => null;
    expect((await rotateRefreshToken(p.pair.refreshToken)).kind).toBe("retry");
    Object.assign(refreshTokenPorts, realPorts);
    expect((await rotateRefreshToken(p.pair.refreshToken)).kind).toBe("rotated");
  });

  it("unknown or malformed tokens are refused the same way", async () => {
    expect((await rotateRefreshToken("amr_" + "x".repeat(43))).kind).toBe("refused");
    expect((await rotateRefreshToken("nope")).kind).toBe("refused");
    expect(await codeOf(identity.refreshTokens({ refreshToken: "nope" }))).toBe("unauthenticated");
  });
});

describe("reuse detection", () => {
  it("a spent token presented again ends the family and the session, records it and emails", async () => {
    const p = await started("rt-reuse");
    const alert = vi.fn(
      async (
        _s: Parameters<typeof refreshTokenPorts.alert>[0],
        _dedupe?: string,
      ): Promise<"alerted" | "skipped"> => "alerted",
    );
    refreshTokenPorts.alert = alert;
    const next = await rotated(p.pair.refreshToken);
    // The thief (or the app) presents the spent one.
    expect((await rotateRefreshToken(p.pair.refreshToken)).kind).toBe("refused");
    const f = await familyOf(p.sessionId);
    expect(f?.ended_reason).toBe("reuse");
    expect(await sessionExists(p.sessionId)).toBe(false);
    expect(await events(p.userId, "session.refresh_reused")).toBe(1);
    expect(alert).toHaveBeenCalledTimes(1);
    // Under the reuse's own key (the spent token was generation 1), never the sign-in email's
    // `<device hash>:<session id>`: the provider would drop it as that day's repeat (verify D4).
    expect(alert).toHaveBeenCalledWith(
      expect.objectContaining({ id: p.sessionId, userId: p.uuid }),
      reuseAlertDedupe(f?.id ?? "", 1),
    );
    // The family's newest token is dead too, and so is its access JWT.
    expect((await rotateRefreshToken(next.refreshToken)).kind).toBe("refused");
    forgetLiveFamily(p.sessionId);
    expect(await familyLiveForSession(p.sessionId)).toBe(false);
    expect(await codeOf(resolveAuth({ authorization: `Bearer ${next.accessToken}` }))).toBe(
      "unauthenticated",
    );
    // A second reuse records nothing more.
    await rotateRefreshToken(p.pair.refreshToken);
    expect(await events(p.userId, "session.refresh_reused")).toBe(1);
  });

  it("two refreshes racing with one token: one pair at most, and the family ends (fail closed)", async () => {
    const p = await started("rt-race");
    refreshTokenPorts.alert = async () => "skipped";
    const [a, b] = await Promise.all([
      rotateRefreshToken(p.pair.refreshToken),
      rotateRefreshToken(p.pair.refreshToken),
    ]);
    const kinds = [a.kind, b.kind].sort();
    expect(kinds).toEqual(["refused", "rotated"]);
    expect((await familyOf(p.sessionId))?.ended_reason).toBe("reuse");
  });
});

describe("expiry and idle", () => {
  it("a token past its expiry ends the family", async () => {
    const p = await started("rt-expired");
    await db.exec`
      UPDATE refresh_tokens SET expires_at = now() - interval '1 second'
      WHERE token_hash = ${hashRefreshToken(p.pair.refreshToken)}`;
    expect((await rotateRefreshToken(p.pair.refreshToken)).kind).toBe("refused");
    expect((await familyOf(p.sessionId))?.ended_reason).toBe("expired");
    expect(await sessionExists(p.sessionId)).toBe(false);
  });

  it("the phone: 14 days idle, judged on a fixed clock", async () => {
    const p = await started("rt-idle-phone");
    const q = await started("rt-idle-phone-ok");
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + 14 * DAY + 60_000);
    await db.exec`UPDATE refresh_tokens SET expires_at = now() + interval '30 days'
      WHERE token_hash IN (${hashRefreshToken(p.pair.refreshToken)}, ${hashRefreshToken(q.pair.refreshToken)})`;
    await db.exec`UPDATE "session" SET "expiresAt" = now() + interval '60 days'
      WHERE id IN (${p.sessionId}, ${q.sessionId})`;
    // q was used 13 days ago; p was last used at its start.
    await db.exec`UPDATE refresh_families SET last_used_at = ${new Date(Date.now() - 13 * DAY)}
      WHERE session_id = ${q.sessionId}`;
    expect((await rotateRefreshToken(p.pair.refreshToken)).kind).toBe("refused");
    expect((await familyOf(p.sessionId))?.ended_reason).toBe("idle");
    expect(await events(p.userId, "session.ended_by_policy")).toBeGreaterThanOrEqual(1);
    expect((await rotateRefreshToken(q.pair.refreshToken)).kind).toBe("rotated");
  });

  it("members on the web: 24 hours idle; flag off ends nothing", async () => {
    const off = await person("rt-idle-web-off", CHROME);
    await db.exec`UPDATE "session" SET "lastActiveAt" = now() - interval '25 hours' WHERE id = ${off.sessionId}`;
    sessionIdleGate.flag = async () => false;
    expect((await resolveAuth({ authorization: `Bearer ${off.token}` })).userID).toBe(off.userId);
    expect(await sessionExists(off.sessionId)).toBe(true);
    const web = await person("rt-idle-web", CHROME);
    await db.exec`UPDATE "session" SET "lastActiveAt" = now() - interval '25 hours' WHERE id = ${web.sessionId}`;
    sessionIdleGate.flag = async () => true;
    expect(await codeOf(resolveAuth({ authorization: `Bearer ${web.token}` }))).toBe(
      "unauthenticated",
    );
    expect(await sessionExists(web.sessionId)).toBe(false);
    expect(await events(web.userId, "session.ended_by_policy")).toBe(1);
    // 23 hours: still in.
    const fresh = await person("rt-idle-web-ok", CHROME);
    await db.exec`UPDATE "session" SET "lastActiveAt" = now() - interval '23 hours' WHERE id = ${fresh.sessionId}`;
    expect((await resolveAuth({ authorization: `Bearer ${fresh.token}` })).userID).toBe(
      fresh.userId,
    );
  });

  it("an older app's session token: 14 days idle on the phone, also before Better Auth mints", async () => {
    sessionIdleGate.flag = async () => true;
    const p = await person("rt-idle-legacy");
    await db.exec`UPDATE "session" SET "lastActiveAt" = now() - interval '13 days' WHERE id = ${p.sessionId}`;
    expect(await sessionCredentialGate({ authorization: `Bearer ${p.token}` })).toBe("pass");
    await db.exec`UPDATE "session" SET "lastActiveAt" = now() - interval '15 days' WHERE id = ${p.sessionId}`;
    expect(await sessionCredentialGate({ authorization: `Bearer ${p.token}` })).toBe("refuse");
    expect(await sessionExists(p.sessionId)).toBe(false);
  });

  it("realm-host and support sessions are left to their own rules", async () => {
    sessionIdleGate.flag = async () => true;
    const p = await person("rt-idle-realm", CHROME);
    const long = new Date(Date.now() - 90 * DAY);
    expect(
      await judgeSessionIdle({
        id: p.sessionId,
        userId: p.uuid,
        client: null,
        lastActiveAt: long,
        realmKind: "authority",
        impersonationId: null,
      }),
    ).toBe("ok");
    expect(await sessionExists(p.sessionId)).toBe(true);
  });

  it("operators keep 30 minutes idle / 12 hours; officials their authority's policy (fixed clock)", () => {
    expect(OPERATOR_SESSION_DEFAULTS.idleMinutes.default).toBe(OPERATOR_IDLE_MINUTES);
    expect(OPERATOR_SESSION_DEFAULTS.maxAgeHours.default).toBe(OPERATOR_ABSOLUTE_HOURS);
    const policy = defaultSignInPolicy("authority");
    const now = Date.UTC(2026, 10, 29, 12, 0, 0);
    const facts = {
      createdAt: new Date(now - 60_000).toISOString(),
      signInMethod: policy.methods.allowed[0] ?? "passkey",
      secondFactor: "passkey",
      secondFactorAt: null,
      providerMfa: false,
    };
    const within = new Date(now - policy.session.idleMinutes * 60_000).toISOString();
    const beyond = new Date(now - policy.session.idleMinutes * 60_000 - 1).toISOString();
    expect(judgeRealmSession(policy, { ...facts, lastActiveAt: within }, now).ok).toBe(true);
    expect(judgeRealmSession(policy, { ...facts, lastActiveAt: beyond }, now)).toEqual({
      ok: false,
      reason: "idle",
    });
  });
});

describe("every way a session ends ends its families", () => {
  it("sign out everywhere revokes every refresh family", async () => {
    const p = await started("rt-everywhere");
    const second = await getAuth().api.signInEmail({
      body: { email: p.email, password },
      headers: new Headers({ "user-agent": PHONE }),
    });
    const s2 = await db.queryRow<{
      id: string;
    }>`SELECT id FROM "session" WHERE token = ${second.token}`;
    if (!s2) throw new Error("no second session");
    const out2 = await startRefreshFamily(s2.id, p.uuid, bearerFacts);
    if (typeof out2 === "string") throw new Error(out2);
    // Better Auth's "sign out everywhere", through a translated request of the first device.
    const t = await translatedSessionOf(p.pair.accessToken);
    if (!t) throw new Error("not translated");
    const answer = await translatedAnswer(
      {
        url: "/auth/revoke-sessions",
        method: "POST",
        headers: { "content-type": "application/json" },
        body: Buffer.from("{}"),
      },
      t,
    );
    expect(answer.status).toBe(200);
    expect((await familyOf(p.sessionId))?.ended_reason).toBe("session_ended");
    expect((await familyOf(s2.id))?.ended_reason).toBe("session_ended");
    expect((await rotateRefreshToken(p.pair.refreshToken)).kind).toBe("refused");
    expect((await rotateRefreshToken(out2.refreshToken)).kind).toBe("refused");
  });

  it("the app's sign-out with its refresh token ends the family and the session", async () => {
    const p = await started("rt-revoke");
    await revokeRefreshFamily(p.pair.refreshToken);
    expect((await familyOf(p.sessionId))?.ended_reason).toBe("signed_out");
    expect(await sessionExists(p.sessionId)).toBe(false);
    expect(await events(p.userId, "session.revoked")).toBe(1);
    // The endpoint answers ok for any token, known or not.
    await expect(identity.revokeTokens({ refreshToken: p.pair.refreshToken })).resolves.toEqual({
      ok: true,
    });
    await expect(identity.revokeTokens({ refreshToken: "nope" })).resolves.toEqual({ ok: true });
  });
});

describe("/auth/* with a rotated access JWT (translated)", () => {
  it("Better Auth answers as the session; the session token never comes back", async () => {
    const p = await started("rt-translate");
    const t = await translatedSessionOf(p.pair.accessToken);
    expect(t?.sessionId).toBe(p.sessionId);
    if (!t) return;
    const got = await translatedAnswer(
      { url: "/auth/get-session", method: "GET", headers: {}, body: null },
      t,
    );
    expect(got.status).toBe(200);
    expect(got.headers.some(([n]) => n === "set-auth-token")).toBe(false);
    expect(got.cookies.some((c) => c.includes("session_token"))).toBe(false);
    // JSON and form-encoded bodies, exactly as Better Auth parses them (auth-read rule).
    const viaJson = await translatedAnswer(
      {
        url: "/auth/update-user",
        method: "POST",
        headers: { "content-type": "application/json" },
        body: Buffer.from(JSON.stringify({ name: "Rana Json" })),
      },
      t,
    );
    expect(viaJson.status).toBe(200);
    const viaForm = await translatedAnswer(
      {
        url: "/auth/update-user",
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: Buffer.from("name=Rana+Form"),
      },
      t,
    );
    expect(viaForm.status).toBeLessThan(500);
    const name = await db.queryRow<{ name: string }>`SELECT name FROM "user" WHERE id = ${p.uuid}`;
    expect(["Rana Json", "Rana Form"]).toContain(name?.name);
  });

  it("an access JWT never mints another; a cookie sent beside it is never used", async () => {
    const p = await started("rt-translate-mint");
    const t = await translatedSessionOf(p.pair.accessToken);
    if (!t) throw new Error("not translated");
    const mint = await translatedAnswer(
      { url: "/auth/token", method: "GET", headers: {}, body: null },
      t,
    );
    expect(mint.status).toBe(403);
    // Another person's cookie in the same request: dropped, the JWT's session answers.
    const other = await person("rt-translate-cookie", CHROME);
    const got = await translatedAnswer(
      {
        url: "/auth/get-session",
        method: "GET",
        headers: { cookie: `better-auth.session_token=${other.token}` },
        body: null,
      },
      t,
    );
    expect(String(got.body)).toContain(p.uuid);
    expect(String(got.body)).not.toContain(other.uuid);
  });

  it("an older app's JWT (no rot) and a JWT of an ended family are not translated", async () => {
    const legacy = await person("rt-legacy-jwt");
    const minted = await getAuth().api.getToken({
      headers: new Headers({ authorization: `Bearer ${legacy.token}` }),
    });
    expect((await verifyAccessJwt(minted.token))?.rot).toBe(false);
    expect(await translatedSessionOf(minted.token)).toBeNull();
    const p = await started("rt-ended-jwt");
    await revokeRefreshFamily(p.pair.refreshToken);
    expect(await translatedSessionOf(p.pair.accessToken)).toBeNull();
  });
});

/** One GET to the real /auth/* mount (`serveAuthMount`) on a local HTTP server, headers as given. */
async function viaMount(
  path: string,
  headers: Record<string, string>,
): Promise<{ status: number; body: string }> {
  const server = createServer((req, res) => {
    serveAuthMount(req, res).catch(() => {
      res.statusCode = 500;
      res.end();
    });
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", () => done()));
  const address = server.address();
  const port = typeof address === "object" && address !== null ? address.port : 0;
  try {
    return await new Promise((done, fail) => {
      const req = httpRequest({ host: "127.0.0.1", port, path, method: "GET", headers }, (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (c: Buffer) => chunks.push(c));
        res.on("end", () =>
          done({ status: res.statusCode ?? 0, body: Buffer.concat(chunks).toString() }),
        );
      });
      req.on("error", fail);
      req.end();
    });
  } finally {
    await new Promise<void>((done) => server.close(() => done()));
  }
}

/**
 * The header shapes the verifier showed a re-parse reading differently from Better Auth (verify
 * D1): a decoy cookie whose name ends in `session_token` before the real one; two cookies of the
 * exact name (Better Auth keeps the last); a quoted value (Better Auth strips the quotes).
 */
const cookieShapes = (c: { name: string; raw: string }): [string, string][] => [
  ["a decoy cookie first", `x.session_token=${"A".repeat(20)}; ${c.name}=${c.raw}`],
  ["the exact name twice", `${c.name}=${"A".repeat(20)}.${"B".repeat(43)}%3D; ${c.name}=${c.raw}`],
  ["a quoted value", `${c.name}="${c.raw}"`],
];

const readBy = async (headers: Record<string, string>) =>
  (await getAuth().api.getSession({ headers: new Headers(headers) }))?.session.id ?? null;

describe("the /auth/* mount judges the session Better Auth resolves (verify D1)", () => {
  it("a bound session's cookie, in every shape Better Auth reads, is refused and mints nothing", async () => {
    const p = await started("rt-mount-cookie");
    for (const [, cookie] of cookieShapes(p.cookie)) {
      // Better Auth itself reads the bound session from this shape ...
      expect(await readBy({ cookie })).toBe(p.sessionId);
      // ... so the mount refuses it before the route runs: no JWT for a copied token.
      expect(await sessionCredentialGate({ cookie })).toBe("refuse");
      const minted = await viaMount("/auth/token", { cookie });
      expect(minted.status).toBe(401);
      expect(minted.body).not.toContain('"token"');
      expect((await viaMount("/auth/get-session", { cookie })).status).toBe(401);
    }
  });

  it("a JWT-shaped bearer made from the signed token (`<token>.<signature>.x`) mints nothing", async () => {
    const p = await started("rt-mount-bearer");
    const headers = { authorization: `Bearer ${p.cookie.raw}.x` };
    const seen = await readBy(headers);
    // Whatever Better Auth's bearer plugin makes of it, the gate follows that read exactly ...
    expect(await sessionCredentialGate(headers)).toBe(seen === null ? "pass" : "refuse");
    // ... and the mount never answers it with a token.
    const minted = await viaMount("/auth/token", headers);
    expect(minted.status).toBe(401);
    expect(minted.body).not.toContain('"token"');
    // The bare and the signed bearer are refused as before.
    expect((await viaMount("/auth/token", { authorization: `Bearer ${p.token}` })).status).toBe(
      401,
    );
    expect(
      (
        await viaMount("/auth/token", {
          authorization: `Bearer ${decodeURIComponent(p.cookie.raw)}`,
        })
      ).status,
    ).toBe(401);
    // The family's own access JWT still works there (translated, server-side).
    expect(
      (await viaMount("/auth/get-session", { authorization: `Bearer ${p.pair.accessToken}` }))
        .status,
    ).toBe(200);
  });

  it("an unbound session in the same shapes goes on to Better Auth (and mints, as before)", async () => {
    const p = await person("rt-mount-unbound");
    for (const [, cookie] of cookieShapes(p.cookie)) {
      expect(await sessionCredentialGate({ cookie })).toBe("pass");
      const minted = await viaMount("/auth/token", { cookie });
      expect(minted.status).toBe(200);
      expect(minted.body).toContain('"token"');
    }
  });

  it("an idle session in a decoy-cookie shape is ended before Better Auth mints", async () => {
    sessionIdleGate.flag = async () => true;
    const web = await person("rt-mount-idle", CHROME);
    await db.exec`UPDATE "session" SET "lastActiveAt" = now() - interval '25 hours' WHERE id = ${web.sessionId}`;
    const decoy = cookieShapes(web.cookie)[0]?.[1] ?? "";
    expect((await viaMount("/auth/token", { cookie: decoy })).status).toBe(401);
    expect(await sessionExists(web.sessionId)).toBe(false);
    expect(await events(web.userId, "session.ended_by_policy")).toBe(1);
  });
});

describe("back-compat: an app that only knows the session token", () => {
  it("keeps working until its session ends, then is asked to sign in, with no crash", async () => {
    const p = await person("rt-old-app");
    // As before: the raw bearer authenticates and /auth/token mints a JWT that authenticates.
    expect((await resolveAuth({ authorization: `Bearer ${p.token}` })).method).toBe("bearer");
    const minted = await getAuth().api.getToken({
      headers: new Headers({ authorization: `Bearer ${p.token}` }),
    });
    const viaJwt = await resolveAuth({ authorization: `Bearer ${minted.token}` });
    expect(viaJwt.userID).toBe(p.userId);
    expect(await sessionCredentialGate({ authorization: `Bearer ${p.token}` })).toBe("pass");
    // Its session ends (signed out elsewhere): a clean unauthenticated answer, never a 500.
    await db.exec`DELETE FROM "session" WHERE id = ${p.sessionId}`;
    expect(await codeOf(resolveAuth({ authorization: `Bearer ${p.token}` }))).toBe(
      "unauthenticated",
    );
    expect(
      await codeOf(
        getAuth().api.getToken({ headers: new Headers({ authorization: `Bearer ${p.token}` }) }),
      ),
    ).not.toBe("ok");
    expect(await familyOf(p.sessionId)).toBeNull();
  });
});
