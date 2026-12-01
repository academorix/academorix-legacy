import { randomBytes } from "node:crypto";

import { fromPublicId, uuidv7 } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { identity, tenancy } from "~encore/clients";

import {
  hasFreshSsoStepUp,
  requireFreshSsoStepUp,
} from "../../../../../../platform/service-kit/step-up";
import { idem, testSlug } from "../../../../../../platform/service-kit/testing";
import { resolveAuth } from "../services/auth.service";
import { getAuth } from "../services/better-auth.service";
import { db } from "../../../database/database";
import {
  fixConn,
  newState,
  setProviderFetchForTests,
  startUrlFor,
  takeState,
  type ConnectionRow,
} from "../../sso/actions/sso.action";
import { finishSsoStepUp } from "../actions/sso-step-up";

/*
 * The single sign-on step-up before a named record (AuthRealmStates F; sso-step-up.ts,
 * lib/step-up.ts). The provider round trip itself is sso.test.ts's; here the verified answer is
 * handed to `finishSsoStepUp` as the callback would, and the session is read back through the
 * authHandler:
 *
 *   - a fresh stamp (the answer names the person who asked) opens named records;
 *   - a stale or absent stamp is refused (`sso_reauth_required`);
 *   - another user's answer never stamps the asker's session, and one person's stamp never counts
 *     for another person's session;
 *   - a session of another realm, or one that ended, is never stamped.
 */

const password = randomBytes(18).toString("base64url");

describe("single sign-on step-up before a named record", () => {
  const domain = `${testSlug("nysa")}.test`;
  let conn: ConnectionRow;
  let orgId: string;
  let khalid: { userId: string; email: string; token: string; sessionId: string };
  let mariam: { userId: string; email: string; token: string; sessionId: string };

  async function person(tag: string) {
    const email = `${testSlug(tag)}@${domain}`;
    const { userId } = await identity.createUser({
      email,
      name: `${tag} Mansoori`,
      password,
      givenName: tag,
      familyName: "Mansoori",
    });
    const token = (await getAuth().api.signInEmail({ body: { email, password } })).token;
    const row = await db.queryRow<{ id: string }>`SELECT id FROM "session" WHERE token = ${token}`;
    if (!row) throw new Error("no session");
    return { userId, email, token, sessionId: row.id };
  }

  /** Bind a session to the organization's realm, as its host's child session is. */
  const bind = (sessionId: string) =>
    db.exec`UPDATE "session" SET "realmKind" = 'organization', "realmId" = ${orgId}
            WHERE id = ${sessionId}`;

  /** A step-up state as `beginSsoStepUp` leaves it, taken as the provider's answer takes it. */
  async function stateFor(who: { userId: string; sessionId: string }) {
    const raw = await newState({
      connectionId: conn.id,
      purpose: "step_up",
      returnHost: "elite.example",
      startedBy: who.userId,
      sessionId: who.sessionId,
      returnPath: "/sso-confirmed",
    });
    const state = await takeState(raw);
    if (!state) throw new Error("no state");
    return state;
  }

  /** The provider's answer; it signed the person in just now unless told otherwise. */
  const claimsOf = (
    who: { email: string },
    subject: string,
    authAt: number | null = Date.now(),
  ) => ({
    subject,
    email: who.email,
    name: null,
    groups: [],
    mfa: true,
    authAt,
  });

  const authOf = (token: string) => resolveAuth({ authorization: `Bearer ${token}` });

  beforeAll(async () => {
    khalid = await person("ssok");
    mariam = await person("ssom");
    const owner = await resolveAuth({ authorization: `Bearer ${khalid.token}` });
    await tenancy.createAcademy(
      {
        idempotencyKey: idem(),
        name: "Academy step-up",
        sports: ["football"],
        country: "AE",
        language: "en",
        slug: testSlug("ssoa"),
      },
      { authData: owner },
    );
    const [org] = (await tenancy.myOrganizations({ authData: owner })).organizations;
    if (!org) throw new Error("no organization");
    orgId = org.id;
    const id = uuidv7();
    await db.exec`
      INSERT INTO sso_connections (id, realm_kind, realm_id, protocol, label, status, created_by, updated_by)
      VALUES (${id}, 'organization', ${orgId}, 'oidc', 'Elite single sign-on', 'configured',
        ${khalid.userId}, ${khalid.userId})`;
    await db.exec`
      INSERT INTO sso_domains (id, connection_id, domain, verification_token, status, verified_at)
      VALUES (${uuidv7()}, ${id}, ${domain}, 'token', 'verified', now())`;
    const row = fixConn(
      await db.queryRow<ConnectionRow>`SELECT * FROM sso_connections WHERE id = ${id}`,
    );
    if (!row) throw new Error("no connection");
    conn = row;
    await bind(khalid.sessionId);
    await bind(mariam.sessionId);
  });

  it("refuses a named record without a stamp", async () => {
    const a = await authOf(khalid.token);
    expect(a.ssoStepUpAt ?? null).toBeNull();
    expect(() => requireFreshSsoStepUp(a)).toThrow();
  });

  it("stamps the asking session when the answer names the person who asked, and opens records", async () => {
    const back = await finishSsoStepUp(
      conn,
      await stateFor(khalid),
      claimsOf(khalid, "sub-khalid"),
    );
    expect(back).toBe("https://elite.example/sso-confirmed#sso_step_up=confirmed");
    const a = await authOf(khalid.token);
    expect(hasFreshSsoStepUp(a)).toBe(true);
    expect(() => requireFreshSsoStepUp(a)).not.toThrow();
  });

  it("never counts one person's stamp for another person's session", async () => {
    const b = await authOf(mariam.token);
    expect(b.ssoStepUpAt ?? null).toBeNull();
    expect(hasFreshSsoStepUp(b)).toBe(false);
  });

  it("never stamps the asker's session with another user's answer", async () => {
    const back = await finishSsoStepUp(
      conn,
      await stateFor(mariam),
      claimsOf(khalid, "sub-khalid-2"),
    );
    expect(back).toBe(
      "https://elite.example/sso-confirmed#sso_step_up=failed&reason=not_the_same_person",
    );
    expect(hasFreshSsoStepUp(await authOf(mariam.token))).toBe(false);
    const failed = await db.queryAll<{ details: Record<string, unknown> }>`
      SELECT details FROM security_events
      WHERE actor_id = ${mariam.userId} AND action = 'step_up.failed' ORDER BY at`;
    expect(failed.at(-1)?.details).toMatchObject({ factor: "sso", reason: "not_the_same_person" });
  });

  it("refuses an answer from a provider session older than the step-up: nothing is stamped", async () => {
    await db.exec`UPDATE "session" SET "ssoStepUpAt" = NULL WHERE id = ${khalid.sessionId}`;
    // auth_time / AuthnInstant an hour back: the provider bounced on a session it already held.
    const back = await finishSsoStepUp(
      conn,
      await stateFor(khalid),
      claimsOf(khalid, "sub-khalid", Date.now() - 3_600_000),
    );
    expect(back).toBe(
      "https://elite.example/sso-confirmed#sso_step_up=failed&reason=not_reauthenticated",
    );
    const row = await db.queryRow<{ at: Date | null }>`
      SELECT "ssoStepUpAt" AS at FROM "session" WHERE id = ${khalid.sessionId}`;
    expect(row?.at ?? null).toBeNull();
    const failed = await db.queryAll<{ details: Record<string, unknown> }>`
      SELECT details FROM security_events
      WHERE actor_id = ${khalid.userId} AND action = 'step_up.failed' ORDER BY at`;
    expect(failed.at(-1)?.details).toMatchObject({ factor: "sso", reason: "not_reauthenticated" });
  });

  it("refuses an answer that carries no moment of sign-in at all", async () => {
    const back = await finishSsoStepUp(
      conn,
      await stateFor(khalid),
      claimsOf(khalid, "sub-khalid", null),
    );
    expect(back).toContain("reason=not_reauthenticated");
    expect(hasFreshSsoStepUp(await authOf(khalid.token))).toBe(false);
  });

  it("asks the provider to sign the person in again: prompt=login and max_age=0", async () => {
    const issuer = "https://login.elite.example";
    setProviderFetchForTests(async () =>
      Response.json({
        issuer,
        authorization_endpoint: `${issuer}/authorize`,
        token_endpoint: `${issuer}/token`,
        jwks_uri: `${issuer}/jwks`,
      }),
    );
    try {
      const oidc: ConnectionRow = { ...conn, issuer, client_id: "client-elite" };
      const raw = await newState({
        connectionId: conn.id,
        purpose: "step_up",
        returnHost: "elite.example",
        startedBy: khalid.userId,
        sessionId: khalid.sessionId,
        returnPath: "/",
        verifier: "v".repeat(43),
        nonce: "n".repeat(22),
      });
      const url = new URL(
        await startUrlFor(oidc, raw, {
          verifier: "v".repeat(43),
          nonce: "n".repeat(22),
          forceReauth: true,
        }),
      );
      expect(url.searchParams.get("prompt")).toBe("login");
      expect(url.searchParams.get("max_age")).toBe("0");
      // A plain sign-in is not forced.
      const plain = new URL(
        await startUrlFor(oidc, raw, { verifier: "v".repeat(43), nonce: "n".repeat(22) }),
      );
      expect(plain.searchParams.get("prompt")).toBeNull();
      expect(plain.searchParams.get("max_age")).toBeNull();
    } finally {
      setProviderFetchForTests(fetch);
    }
  });

  it("refuses a stale stamp", async () => {
    await db.exec`UPDATE "session" SET "ssoStepUpAt" = now() - interval '11 minutes'
                  WHERE id = ${khalid.sessionId}`;
    const a = await authOf(khalid.token);
    expect(a.ssoStepUpAt).not.toBeNull();
    expect(hasFreshSsoStepUp(a)).toBe(false);
    expect(() => requireFreshSsoStepUp(a)).toThrow();
  });

  it("never stamps a session of another realm, or one that ended", async () => {
    const other = await person("ssox");
    // Not bound to the organization's realm: the answer is right, the session is not this realm's.
    const back = await finishSsoStepUp(conn, await stateFor(other), claimsOf(other, "sub-other"));
    expect(back).toContain("sso_step_up=failed");
    const row = await db.queryRow<{ at: Date | null }>`
      SELECT "ssoStepUpAt" AS at FROM "session" WHERE id = ${other.sessionId}`;
    expect(row?.at ?? null).toBeNull();
    await bind(other.sessionId);
    const state = await stateFor(other);
    await db.exec`DELETE FROM "session" WHERE "userId" = ${fromPublicId("user", other.userId)}`;
    expect(await finishSsoStepUp(conn, state, claimsOf(other, "sub-other"))).toContain(
      "reason=session_ended",
    );
  });
});
