import { randomBytes } from "node:crypto";

import { beforeAll, describe, expect, it } from "vitest";
import { identity, settings, tenancy } from "~encore/clients";

import type { AuthData } from "../../lib/auth-data";
import { authAs, grant, idem, testSlug } from "../../lib/testing";
import { assistantAuthData, revokeByToken, tokenGrant } from "./assistant-connect";
import {
  authorizationServerMetadata,
  checkRegistration,
  mcpChallenge,
  protectedResourceMetadata,
  redirectUriOk,
  resourceOk,
  scopeOk,
  tokenHash,
} from "./assistant-oauth";
import { resolveAuth } from "./auth";
import { getAuth } from "./better-auth";
import { sha256url } from "./custom-host-sign-in";
import { db } from "./db";

/*
 * ACA-518 — connected assistants: an MCP client registers, the person consents in the console,
 * the code + PKCE verifier buys a scoped token that resolves to the person in that academy
 * (only through the MCP lookup, never the authHandler), refresh rotates and a replayed refresh
 * token ends the connection, revoke is immediate, and the academy can switch it off.
 */

const REDIRECT = "https://claude.ai/api/mcp/auth_callback";

describe("assistant OAuth helpers", () => {
  it("accepts https and loopback redirect URIs only", () => {
    expect(redirectUriOk(REDIRECT)).toBe(true);
    expect(redirectUriOk("http://127.0.0.1:33418/callback")).toBe(true);
    expect(redirectUriOk("http://localhost/cb")).toBe(true);
    for (const bad of [
      "http://evil.example/cb",
      "https://x.test/cb#frag",
      "javascript:alert(1)",
      3,
    ])
      expect(redirectUriOk(bad)).toBe(false);
  });

  it("registers public clients only", () => {
    expect(checkRegistration({ redirect_uris: [REDIRECT], client_name: " Claude " })).toEqual({
      clientName: "Claude",
      redirectUris: [REDIRECT],
    });
    expect(checkRegistration({ redirect_uris: [] })).toMatchObject({
      error: "invalid_redirect_uri",
    });
    expect(
      checkRegistration({
        redirect_uris: [REDIRECT],
        token_endpoint_auth_method: "client_secret_basic",
      }),
    ).toMatchObject({ error: "invalid_client_metadata" });
    expect(
      checkRegistration({ redirect_uris: [REDIRECT], grant_types: ["password"] }),
    ).toMatchObject({
      error: "invalid_client_metadata",
    });
  });

  it("publishes discovery documents that point at each other", () => {
    const base = "https://api.example.test";
    const pr = protectedResourceMetadata(base);
    expect(pr).toMatchObject({ resource: `${base}/assistant/mcp`, authorization_servers: [base] });
    const as = authorizationServerMetadata(base);
    expect(as.issuer).toBe(base);
    expect(as.code_challenge_methods_supported).toEqual(["S256"]);
    expect(mcpChallenge(base)).toContain("/.well-known/oauth-protected-resource/assistant/mcp");
    expect(scopeOk(undefined) && scopeOk("billing") && !scopeOk("billing admin")).toBe(true);
    expect(resourceOk(`${base}/assistant/mcp/`, base) && !resourceOk(`${base}/x`, base)).toBe(true);
  });
});

async function provision(label: string) {
  const t = await tenancy.provisionTenant({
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
  return { ...t, owner: authAs({ tenantID: t.tenantId, grants: [grant("owner", t.rootPath)] }) };
}

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

describe("identity: connected assistants", () => {
  let A: Awaited<ReturnType<typeof provision>>;
  let parent: AuthData;
  let userId: string;
  const clientId = `amxc_${randomBytes(12).toString("base64url")}`;

  /** A parked authorize request (what GET /identity/oauth/authorize stores). */
  async function park() {
    const request = randomBytes(32).toString("base64url");
    const verifier = randomBytes(32).toString("base64url");
    await db.exec`
      INSERT INTO assistant_auth_requests (request_hash, client_id, redirect_uri, code_challenge, state, expires_at)
      VALUES (${tokenHash(request)}, ${clientId}, ${REDIRECT}, ${sha256url(verifier)}, 'st-1',
              ${new Date(Date.now() + 600_000)})`;
    return { request, verifier };
  }

  async function connect() {
    const { request, verifier } = await park();
    const { redirectTo } = await identity.decideAssistantConsent(
      { request, approve: true },
      { authData: parent },
    );
    const u = new URL(redirectTo);
    expect(u.origin + u.pathname).toBe(REDIRECT);
    expect(u.searchParams.get("state")).toBe("st-1");
    return { code: u.searchParams.get("code")!, verifier };
  }

  const exchange = (c: { code: string; verifier: string }) =>
    tokenGrant({
      grant_type: "authorization_code",
      code: c.code,
      code_verifier: c.verifier,
      client_id: clientId,
      redirect_uri: REDIRECT,
    });

  beforeAll(async () => {
    A = await provision("asst");
    const email = `${testSlug("asst")}@example.test`;
    const password = randomBytes(18).toString("base64url");
    ({ userId } = await identity.createUser({
      email,
      name: "Layla Saeed",
      password,
      givenName: "Layla",
      familyName: "Saeed",
    }));
    await identity.addMembership({ userId, tenantId: A.tenantId, personas: [] });
    const { token } = await getAuth().api.signInEmail({ body: { email, password } });
    const signedIn = await resolveAuth({ authorization: `Bearer ${token}` });
    await identity.switchTenant(
      { idempotencyKey: idem(), tenantId: A.tenantId },
      { authData: signedIn },
    );
    parent = await resolveAuth({ authorization: `Bearer ${token}` });
    await db.exec`
      INSERT INTO assistant_clients (client_id, client_name, redirect_uris)
      VALUES (${clientId}, 'Claude', ${[REDIRECT]})`;
  });

  it("shows the consent facts, then trades code + verifier for a scoped token", async () => {
    const { request, verifier } = await park();
    const view = await identity.assistantConsent({ request }, { authData: parent });
    expect(view).toMatchObject({
      clientName: "Claude",
      redirectHost: "claude.ai",
      academyName: "asst academy",
      allowed: true,
      scope: "billing",
    });
    const { redirectTo } = await identity.decideAssistantConsent(
      { request, approve: true },
      { authData: parent },
    );
    const c = { code: new URL(redirectTo).searchParams.get("code")!, verifier };
    // The request is spent.
    expect(await code(identity.assistantConsent({ request }, { authData: parent }))).toBe(
      "not_found",
    );

    const r = await exchange(c);
    if (!r.ok) throw new Error(r.why);
    expect(r.body.access_token).toMatch(/^amxa_/);
    expect(r.body.refresh_token).toMatch(/^amxr_/);
    expect(r.body).toMatchObject({ token_type: "Bearer", scope: "billing", expires_in: 3600 });
    // The code works once.
    expect((await exchange(c)).ok).toBe(false);

    const a = await assistantAuthData(r.body.access_token);
    expect(a).toMatchObject({
      method: "assistant",
      userID: userId,
      tenantID: A.tenantId,
      sessionID: null,
      operator: false,
    });
    // Through the internal endpoint the MCP uses, too.
    expect((await identity.assistantAuth({ token: r.body.access_token })).authData?.userID).toBe(
      userId,
    );
    // Never a session anywhere else.
    expect(await code(resolveAuth({ authorization: `Bearer ${r.body.access_token}` }))).toBe(
      "unauthenticated",
    );

    const list = await identity.listAssistantConnections({ authData: parent });
    const row = list.connections.find((x) => x.clientName === "Claude");
    expect(row?.lastUsedAt).not.toBeNull();
    expect(JSON.stringify(list)).not.toContain(r.body.access_token);
  });

  it("refuses a wrong verifier and burns the code", async () => {
    const c = await connect();
    expect(await exchange({ ...c, verifier: randomBytes(32).toString("base64url") })).toMatchObject(
      {
        ok: false,
        error: "invalid_grant",
      },
    );
    expect((await exchange(c)).ok).toBe(false);
  });

  it("rotates refresh tokens; a replayed old one ends the connection", async () => {
    const first = await exchange(await connect());
    if (!first.ok) throw new Error(first.why);
    const refresh = (t: string) =>
      tokenGrant({ grant_type: "refresh_token", refresh_token: t, client_id: clientId });
    const second = await refresh(first.body.refresh_token);
    if (!second.ok) throw new Error(second.why);
    expect(second.body.refresh_token).not.toBe(first.body.refresh_token);
    expect(await assistantAuthData(first.body.access_token)).toBeNull();
    expect(await assistantAuthData(second.body.access_token)).not.toBeNull();
    // Another client can't use it.
    expect(
      await tokenGrant({
        grant_type: "refresh_token",
        refresh_token: second.body.refresh_token,
        client_id: "x",
      }),
    ).toMatchObject({ ok: false });
    // The rotated-out token again: treated as leaked.
    expect((await refresh(first.body.refresh_token)).ok).toBe(false);
    expect(await assistantAuthData(second.body.access_token)).toBeNull();
    expect((await refresh(second.body.refresh_token)).ok).toBe(false);
  });

  it("two simultaneous refreshes with one token: only one gets tokens", async () => {
    const first = await exchange(await connect());
    if (!first.ok) throw new Error(first.why);
    const refresh = () =>
      tokenGrant({
        grant_type: "refresh_token",
        refresh_token: first.body.refresh_token,
        client_id: clientId,
      });
    const both = await Promise.all([refresh(), refresh()]);
    expect(both.filter((r) => r.ok)).toHaveLength(1);
  });

  it("revokes from the list, by RFC 7009, and a denial returns access_denied", async () => {
    const one = await exchange(await connect());
    if (!one.ok) throw new Error(one.why);
    const before = await identity.listAssistantConnections({ authData: parent });
    const target = before.connections[0]!;
    expect(
      await identity.revokeAssistantConnection({ id: target.id }, { authData: parent }),
    ).toEqual({ revoked: true });
    expect(
      await identity.revokeAssistantConnection({ id: target.id }, { authData: parent }),
    ).toEqual({ revoked: false });

    const two = await exchange(await connect());
    if (!two.ok) throw new Error(two.why);
    await revokeByToken(two.body.refresh_token);
    expect(await assistantAuthData(two.body.access_token)).toBeNull();

    const { request } = await park();
    const { redirectTo } = await identity.decideAssistantConsent(
      { request, approve: false },
      { authData: parent },
    );
    expect(new URL(redirectTo).searchParams.get("error")).toBe("access_denied");
  });

  it("the academy can switch connecting off: no new consent, live tokens stop", async () => {
    const live = await exchange(await connect());
    if (!live.ok) throw new Error(live.why);
    await settings.putValue(
      { idempotencyKey: idem(), scope: "tenant", key: "security.assistants.connect", value: false },
      { authData: A.owner },
    );
    try {
      const { request } = await park();
      expect((await identity.assistantConsent({ request }, { authData: parent })).allowed).toBe(
        false,
      );
      expect(
        await code(
          identity.decideAssistantConsent({ request, approve: true }, { authData: parent }),
        ),
      ).toBe("failed_precondition");
      expect(await assistantAuthData(live.body.access_token)).toBeNull();
    } finally {
      await settings.putValue(
        {
          idempotencyKey: idem(),
          scope: "tenant",
          key: "security.assistants.connect",
          value: true,
        },
        { authData: A.owner },
      );
    }
  });

  it("a support session can't consent for the member", async () => {
    const { request } = await park();
    const support = {
      ...parent,
      actingFor: {
        operatorUserID: "usr_x",
        operatorName: "Op",
        grantID: "sag_x",
        grantScope: "account",
        sessionID: "ims_x",
        special: false,
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
      },
    };
    expect(await code(identity.assistantConsent({ request }, { authData: support }))).toBe(
      "permission_denied",
    );
  });
});
