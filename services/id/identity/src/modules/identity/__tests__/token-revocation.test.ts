import { randomBytes } from "node:crypto";

import { fromPublicId } from "@academorix/db";
import { errorCodeOf } from "@academorix/domain";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { identity, tenancy } from "~encore/clients";

import { testSlug } from "../../../../../../platform/service-kit/testing";
import { resolveAuth } from "../services/auth.service";
import { getAuth } from "../services/better-auth.service";
import { db } from "../../../database/database";
import { endEverySession } from "../actions/email-unlock";
import { forgetTokenRevocations, revokeTokensBefore } from "../actions/token-revocation";
import { REVOCATION_TTL_MS } from "../actions/token-revocation-rule";

/*
 * ACA-2919 (and ACA-2773): an ended session stops working at once. Encore suite: written, run on
 * the test track (no Encore suites on box 1). The pure rule and its cache are
 * token-revocation-rule.test.ts; the one-mechanism guard is token-revocation-paths.test.ts.
 */

// A throwaway credential minted per run: never a fixed value in a file.
const password = randomBytes(18).toString("base64url");

const codeOf = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return errorCodeOf((e as { details?: unknown }).details) ?? String(e);
  }
};

async function provision(label: string) {
  return tenancy.provisionTenant({
    accountId: null,
    accountName: `${label} group`,
    slug: testSlug(label),
    name: `${label} academy`,
    businessType: "academy",
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [],
    flags: {},
    scopeConfig: { enabled: ["academy", "team"] },
  });
}

/** A verified member of `tenants`, signed in once (its session token and a JWT minted from it). */
async function member(tag: string, tenants: string[]) {
  const email = `${testSlug(tag)}@example.test`;
  const u = await identity.createUser({
    email,
    name: "Salma Coach",
    password,
    givenName: "Salma",
    familyName: "Coach",
  });
  await db.exec`UPDATE "user" SET "emailVerified" = true WHERE id = ${fromPublicId("user", u.userId)}`;
  for (const tenantId of tenants)
    await identity.addMembership({
      userId: u.userId,
      tenantId,
      personas: [],
      requireVerified: false,
    });
  const token = (await getAuth().api.signInEmail({ body: { email, password } })).token;
  const headers = new Headers({ authorization: `Bearer ${token}` });
  const { token: jwt } = await getAuth().api.getToken({ headers });
  return { email, userId: u.userId, token, jwt, headers };
}

const bearer = (t: string, tenantHint?: string) =>
  resolveAuth({ authorization: `Bearer ${t}`, ...(tenantHint ? { tenantHint } : {}) });

/** The issue times are milliseconds apart from the stamp in a fast suite: move past them. */
const tick = () => new Promise((r) => setTimeout(r, 1_100));

describe("ACA-2919: revoked-before on every credential", () => {
  let A: { tenantId: string };
  let B: { tenantId: string };

  beforeAll(async () => {
    [A, B] = await Promise.all([provision("trva"), provision("trvb")]);
  });

  afterEach(() => {
    vi.useRealTimers();
    forgetTokenRevocations();
  });

  it('after "This wasn\'t me", an existing session token and JWT are refused on the next request', async () => {
    const m = await member("trv-wm", [A.tenantId]);
    expect((await bearer(m.token)).userID).toBe(m.userId);
    expect((await bearer(m.jwt)).method).toBe("jwt");
    await tick();
    await endEverySession(m.userId);
    expect(await codeOf(bearer(m.token))).toBe("identity_invalid_or_missing_credentials");
    expect(await codeOf(bearer(m.jwt))).toBe("identity_session_ended");
  });

  it("a JWT stays refused by the stamp even if its session row survived (stamp alone)", async () => {
    const m = await member("trv-st", [A.tenantId]);
    expect((await bearer(m.jwt)).method).toBe("jwt");
    await tick();
    await revokeTokensBefore({ userId: m.userId, cause: "sign_out_everywhere" });
    // Rows untouched: only the stamp moved.
    expect(await codeOf(bearer(m.jwt))).toBe("identity_session_ended");
    expect(await codeOf(bearer(m.token))).toBe("identity_session_ended");
  });

  it("another instance's stamp is seen within five seconds (the cache never serves longer)", async () => {
    const m = await member("trv-ttl", [A.tenantId]);
    expect((await bearer(m.jwt)).method).toBe("jwt"); // cached: no stamp
    await tick();
    // Written as another instance would: straight to the table, this instance's cache untouched.
    await db.exec`
      INSERT INTO token_revocations (user_id, scope, revoked_before, cause)
      VALUES (${fromPublicId("user", m.userId)}, '*', now(), 'wasnt_me')`;
    await new Promise((r) => setTimeout(r, REVOCATION_TTL_MS + 100));
    expect(await codeOf(bearer(m.jwt))).toBe("identity_session_ended");
  });

  it("a refresh after the end is refused: a JWT can't be minted from an ended session", async () => {
    const m = await member("trv-rf", [A.tenantId]);
    await tick();
    await endEverySession(m.userId);
    await expect(getAuth().api.getToken({ headers: m.headers })).rejects.toBeTruthy();
  });

  it('"Sign out other devices" ends the JWTs minted from those sessions', async () => {
    const m = await member("trv-oth", [A.tenantId]);
    const other = (await getAuth().api.signInEmail({ body: { email: m.email, password } })).token;
    const { token: otherJwt } = await getAuth().api.getToken({
      headers: new Headers({ authorization: `Bearer ${other}` }),
    });
    expect((await bearer(otherJwt)).method).toBe("jwt");
    forgetTokenRevocations();
    await getAuth().api.revokeOtherSessions({ headers: m.headers });
    forgetTokenRevocations(); // as after the 5 s on another instance
    expect(await codeOf(bearer(otherJwt))).toBe("identity_session_ended");
    expect((await bearer(m.token)).userID).toBe(m.userId);
  });

  it("another member's tokens are never affected", async () => {
    const [m, n] = await Promise.all([
      member("trv-me", [A.tenantId]),
      member("trv-them", [A.tenantId]),
    ]);
    await tick();
    await endEverySession(m.userId);
    expect((await bearer(n.token)).userID).toBe(n.userId);
    expect((await bearer(n.jwt)).userID).toBe(n.userId);
  });

  it("removal from academy A (ACA-2773's cause) refuses tokens there, tenant B is untouched", async () => {
    const m = await member("trv-rm", [A.tenantId, B.tenantId]);
    expect((await bearer(m.token, A.tenantId)).tenantID).toBe(A.tenantId);
    expect((await bearer(m.token, B.tenantId)).tenantID).toBe(B.tenantId);
    await tick();
    await revokeTokensBefore({ userId: m.userId, tenantId: A.tenantId, cause: "removed" });
    expect(await codeOf(bearer(m.token, A.tenantId))).toBe("identity_session_ended");
    expect((await bearer(m.token, B.tenantId)).tenantID).toBe(B.tenantId);
    // Another member of A keeps working there.
    const n = await member("trv-rm2", [A.tenantId]);
    expect((await bearer(n.token, A.tenantId)).tenantID).toBe(A.tenantId);
  });

  it("a stamp only moves forward", async () => {
    const m = await member("trv-fwd", [A.tenantId]);
    const uid = fromPublicId("user", m.userId);
    await revokeTokensBefore({ userId: m.userId, cause: "wasnt_me", now: Date.now() + 60_000 });
    await revokeTokensBefore({
      userId: m.userId,
      cause: "password_reset",
      now: Date.now() - 60_000,
    });
    const row = await db.queryRow<{ at: Date }>`
      SELECT revoked_before AS at FROM token_revocations WHERE user_id = ${uid} AND scope = '*'`;
    expect(row!.at.getTime()).toBeGreaterThan(Date.now() + 30_000);
  });

  it("an academy cause must name its academy, and an every-academy cause none", async () => {
    const m = await member("trv-arg", []);
    await expect(revokeTokensBefore({ userId: m.userId, cause: "removed" })).rejects.toThrow();
    await expect(
      revokeTokensBefore({ userId: m.userId, cause: "wasnt_me", tenantId: A.tenantId }),
    ).rejects.toThrow();
  });

  it("a stamp that can't be read fails closed", async () => {
    const m = await member("trv-fc", [A.tenantId]);
    forgetTokenRevocations();
    const spy = vi.spyOn(db, "queryAll").mockRejectedValueOnce(new Error("unavailable"));
    try {
      expect(await codeOf(bearer(m.token))).toBe("identity_session_ended");
    } finally {
      spy.mockRestore();
    }
    forgetTokenRevocations();
    expect((await bearer(m.token)).userID).toBe(m.userId);
  });

  it("each write is a session.revoked security event with ids and words only", async () => {
    const m = await member("trv-ev", [A.tenantId]);
    await revokeTokensBefore({ userId: m.userId, tenantId: A.tenantId, cause: "deprovisioned" });
    const ev = await db.queryRow<{ details: Record<string, unknown>; realm_id: string | null }>`
      SELECT details, realm_id FROM security_events
       WHERE subject_id = ${m.userId} AND action = 'session.revoked'
       ORDER BY id DESC LIMIT 1`;
    expect(ev?.details).toEqual({
      via: "revoked_before",
      cause: "deprovisioned",
      scope: "academy",
    });
    expect(ev?.realm_id).toBe(A.tenantId);
  });
});
