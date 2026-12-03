import { createHash, randomBytes } from "node:crypto";

import { AI_CONNECTOR_AREA_SCOPES, AI_CONNECTOR_SCOPES } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import { configFor } from "#lib/env-config";
import { NEVER_TOOL_SERVICES } from "../../../../../../../academorix/assistant/src/modules/ai_consent/functions/security/safety-lines";
import {
  OAUTH_DISCOVERY_ON,
  authorizationEndpoint,
  oauthIssuer,
  oauthResources,
  serverMetadata,
} from "../../actions/oauth/config";
import {
  ACCESS_TOKEN_TTL_S,
  CODE_TTL_MS,
  NEVER_SCOPE_WORDS,
  REFRESH_TOKEN_TTL_MS,
  accessTokenClaims,
  authorizeRequest,
  authorizeTarget,
  chosenScopes,
  clientAuthenticated,
  clientCredentials,
  clientDomain,
  clientMetadataFrom,
  codeExchangeProblem,
  connectorClientKey,
  consentDecider,
  grantRefusal,
  isInternalAddress,
  metadataDocumentUrl,
  parseParams,
  parseSigningJwk,
  pkceMatches,
  redirectBack,
  redirectMatches,
  refreshProblem,
  refreshScopes,
  regionProblem,
  requestedScopes,
  resourceFor,
  scopeCatalogueProblem,
  signingKeyPlan,
  tokenHash,
  type StoredGrant,
} from "../../actions/oauth/rules";

/*
 * The authorization server's pure rules (ACA-2714, threat CD). Pure: no server, database or
 * secret; `pnpm --filter @academorix/backend exec vitest run platform/identity/oauth/rules.test.ts`.
 * The flows over the database are in oauth.test.ts (Encore).
 */

const pkce = () => {
  const verifier = randomBytes(32).toString("base64url");
  return { verifier, challenge: createHash("sha256").update(verifier).digest("base64url") };
};

const CLIENT = "https://claude.ai/oauth/mcp-client.json";
const REDIRECT = "https://claude.ai/api/mcp/auth_callback";
const RESOURCES = ["https://api.academorix.com/assistant/mcp", "https://mcp.academorix.com/mcp"];
const CATALOGUE = ["billing.read", "bookings.with_confirmation"];

function query(over: Record<string, string | null> = {}, challenge = pkce().challenge): string {
  const base: Record<string, string> = {
    response_type: "code",
    client_id: CLIENT,
    redirect_uri: REDIRECT,
    code_challenge: challenge,
    code_challenge_method: "S256",
    state: "st-1",
    scope: "billing.read",
    resource: RESOURCES[1] ?? "",
  };
  const u = new URLSearchParams();
  for (const [k, v] of Object.entries({ ...base, ...over })) if (v !== null) u.set(k, v);
  return `?${u.toString()}`;
}

function request(q: string) {
  const t = authorizeTarget(q);
  if (!t.ok) throw new Error(`target refused: ${t.page}`);
  return authorizeRequest(t, { catalogue: CATALOGUE, resources: RESOURCES });
}

describe("PKCE: S256 only, no downgrade", () => {
  it("accepts only the S256 pre-image of the challenge", () => {
    const p = pkce();
    expect(pkceMatches(p.verifier, p.challenge)).toBe(true);
    expect(pkceMatches(pkce().verifier, p.challenge)).toBe(false);
    expect(pkceMatches(undefined, p.challenge)).toBe(false);
    expect(pkceMatches("short", tokenHash("short"))).toBe(false);
    // `plain`: the verifier equal to the challenge never passes.
    expect(pkceMatches(p.challenge, p.challenge)).toBe(false);
  });

  it.each([
    ["no challenge", { code_challenge: null }],
    ["no method (RFC 7636 would read it as plain)", { code_challenge_method: null }],
    ["plain", { code_challenge_method: "plain" }],
    ["lower-case s256", { code_challenge_method: "s256" }],
    ["another method", { code_challenge_method: "S512" }],
    ["a challenge that is not S256-shaped", { code_challenge: "abc" }],
  ])("refuses %s, back to the client with invalid_request", (_label, over) => {
    const r = request(query(over));
    expect(r.ok ? null : { error: r.error.error, state: r.state }).toEqual({
      error: "invalid_request",
      state: "st-1",
    });
  });

  it("a code exchange without the verifier, or with another one, is invalid_grant", () => {
    const p = pkce();
    const code = {
      clientId: CLIENT,
      redirectUri: REDIRECT,
      codeChallenge: p.challenge,
      resource: "https://mcp.academorix.com/mcp",
      expiresAt: new Date(Date.now() + CODE_TTL_MS),
      usedAt: null,
    };
    const ok = {
      clientId: CLIENT,
      redirectUri: REDIRECT,
      verifier: p.verifier,
      resource: undefined,
    };
    expect(codeExchangeProblem(code, ok, new Date())).toBeNull();
    expect(codeExchangeProblem(code, { ...ok, verifier: undefined }, new Date())).toBe(
      "pkce_failed",
    );
    expect(codeExchangeProblem(code, { ...ok, verifier: pkce().verifier }, new Date())).toBe(
      "pkce_failed",
    );
    expect(codeExchangeProblem(code, { ...ok, verifier: p.challenge }, new Date())).toBe(
      "pkce_failed",
    );
  });
});

describe("redirects match byte for byte", () => {
  const client = {
    redirectUris: [
      REDIRECT,
      "http://127.0.0.1:33418/callback",
      "com.example.assistant:/oauth/callback",
    ],
  };

  it.each([REDIRECT, "http://127.0.0.1:33418/callback", "com.example.assistant:/oauth/callback"])(
    "accepts the registered %s",
    (r) => expect(redirectMatches(client, r)).toBe(true),
  );

  it.each([
    `${REDIRECT}/`,
    `${REDIRECT}?x=1`,
    `${REDIRECT}#frag`,
    REDIRECT.toUpperCase(),
    "https://claude.ai/api/mcp/auth_callback/../evil",
    "https://claude.ai.evil.example/api/mcp/auth_callback",
    "https://user@claude.ai/api/mcp/auth_callback",
    "http://claude.ai/api/mcp/auth_callback",
    "javascript:alert(1)",
    "",
  ])("refuses %s", (r) => expect(redirectMatches(client, r)).toBe(false));

  it("a wrong client or redirect is a page error, never a redirect", () => {
    expect(authorizeTarget("?client_id=&redirect_uri=x")).toEqual({
      ok: false,
      page: "invalid_client",
    });
    expect(authorizeTarget(`?client_id=${encodeURIComponent(CLIENT)}`)).toEqual({
      ok: false,
      page: "invalid_request",
    });
    // A parameter twice: refused before anything is trusted, even the redirect.
    expect(
      authorizeTarget(`${query()}&redirect_uri=${encodeURIComponent("https://evil.example/cb")}`),
    ).toEqual({
      ok: false,
      page: "invalid_request",
    });
  });

  it("a code exchanged with another redirect is invalid_grant", () => {
    const p = pkce();
    const code = {
      clientId: CLIENT,
      redirectUri: REDIRECT,
      codeChallenge: p.challenge,
      resource: "https://mcp.academorix.com/mcp",
      expiresAt: new Date(Date.now() + 60_000),
      usedAt: null,
    };
    expect(
      codeExchangeProblem(
        code,
        {
          clientId: CLIENT,
          redirectUri: `${REDIRECT}/x`,
          verifier: p.verifier,
          resource: undefined,
        },
        new Date(),
      ),
    ).toBe("redirect_mismatch");
  });

  it("the answer goes back with the state unchanged and the issuer", () => {
    const url = new URL(
      redirectBack(REDIRECT, "https://auth.academorix.com", "s 1&x", { code: "c1" }),
    );
    expect(url.origin + url.pathname).toBe(REDIRECT);
    expect(url.searchParams.get("code")).toBe("c1");
    expect(url.searchParams.get("state")).toBe("s 1&x");
    expect(url.searchParams.get("iss")).toBe("https://auth.academorix.com");
    const denied = new URL(
      redirectBack(REDIRECT, "https://auth.academorix.com", null, {
        error: "access_denied",
        error_description: "no",
      }),
    );
    expect(denied.searchParams.get("error")).toBe("access_denied");
    expect(denied.searchParams.has("state")).toBe(false);
    expect(denied.searchParams.has("code")).toBe(false);
  });
});

describe("the authorization request", () => {
  it("parses a whole request", () => {
    const p = pkce();
    const r = request(query({}, p.challenge));
    expect(r).toEqual({
      ok: true,
      request: {
        clientId: CLIENT,
        redirectUri: REDIRECT,
        state: "st-1",
        codeChallenge: p.challenge,
        scopes: ["billing.read"],
        resource: "https://mcp.academorix.com/mcp",
      },
    });
  });

  it("only response_type=code", () => {
    const r = request(query({ response_type: "token" }));
    expect(!r.ok && r.error.error).toBe("unsupported_response_type");
  });

  it("an unknown, repeated or forbidden scope is invalid_scope; none means the whole catalogue", () => {
    expect(!request(query({ scope: "billing.read billing.write" })).ok).toBe(true);
    expect(!request(query({ scope: "billing.read billing.read" })).ok).toBe(true);
    expect(!request(query({ scope: "payments.pay" })).ok).toBe(true);
    const all = request(query({ scope: null }));
    expect(all.ok && all.request.scopes).toEqual(CATALOGUE);
  });

  it("an academy, tenant or scope parameter changes nothing (the academy is the session's)", () => {
    const p = pkce();
    const a = request(query({}, p.challenge));
    const b = request(
      `${query({}, p.challenge)}&tenant=ten_other&academy=ten_other&tenant_id=ten_x&active_scope=root.b`,
    );
    expect(b).toEqual(a);
  });

  it("the state is limited and never lost on an error", () => {
    const r = request(query({ state: "x".repeat(513) }));
    expect(!r.ok && r.error.error).toBe("invalid_request");
    expect(!r.ok && r.state).toBeNull();
  });
});

describe("audience binding (RFC 8707)", () => {
  it("defaults to the primary resource and refuses one the server doesn't issue for", () => {
    expect(resourceFor(undefined, RESOURCES)).toBe("https://api.academorix.com/assistant/mcp");
    expect(resourceFor("https://MCP.academorix.com/mcp/", RESOURCES)).toBe(
      "https://mcp.academorix.com/mcp",
    );
    expect(resourceFor("https://evil.example/mcp", RESOURCES)).toBeNull();
    expect(resourceFor("https://mcp.academorix.com/mcp?x=1", RESOURCES)).toBeNull();
    const r = request(query({ resource: "https://api.github.com" }));
    expect(!r.ok && r.error.error).toBe("invalid_target");
  });

  it("a code exchanged for another resource is invalid_grant", () => {
    const p = pkce();
    const code = {
      clientId: CLIENT,
      redirectUri: REDIRECT,
      codeChallenge: p.challenge,
      resource: "https://mcp.academorix.com/mcp",
      expiresAt: new Date(Date.now() + 60_000),
      usedAt: null,
    };
    expect(
      codeExchangeProblem(
        code,
        { clientId: CLIENT, redirectUri: REDIRECT, verifier: p.verifier, resource: RESOURCES[0] },
        new Date(),
      ),
    ).toBe("wrong_resource");
  });

  it("the only resource is the MCP endpoint on the API (ACA-3137 FLAG 6)", () => {
    expect(oauthResources({ apiBaseUrl: "https://api.academorix.com/" })).toEqual([
      "https://api.academorix.com/mcp",
    ]);
    expect(oauthResources({ apiBaseUrl: "http://127.0.0.1:4000" })).toEqual([
      "http://127.0.0.1:4000/mcp",
    ]);
    // ACA-2725: the session endpoint never takes an OAuth token (ACA-2726 retires it).
    expect(oauthResources({ apiBaseUrl: "https://api.academorix.com" })).not.toContain(
      "https://api.academorix.com/assistant/mcp",
    );
  });

  it("no environment issues a token for mcp.<apex> until that host is routed (ACA-3137 FLAG 6)", () => {
    for (const [type, api, encoreEnv, expected] of [
      ["production", "https://x.encr.app", "production-aws", "https://api.academorix.com/mcp"],
      ["production", "https://x.encr.app", "production", "https://api.academorix.com/mcp"],
      ["staging", "https://x.encr.app", "staging-aws", "https://api.academorix.online/mcp"],
      ["staging", "https://x.encr.app", "staging", "https://staging.api.academorix.com/mcp"],
    ] as const) {
      const audiences = oauthResources(configFor(type, api, encoreEnv));
      expect(audiences, encoreEnv).toEqual([expected]);
      for (const a of audiences) expect(new URL(a).hostname.startsWith("mcp."), a).toBe(false);
    }
    // The OAuth server stays dark in production (flip with `ai.oauth`).
    expect(OAUTH_DISCOVERY_ON.production).toBe(false);
  });
});

describe("replay: codes and refresh tokens are single use", () => {
  const p = pkce();
  const code = {
    clientId: CLIENT,
    redirectUri: REDIRECT,
    codeChallenge: p.challenge,
    resource: "https://mcp.academorix.com/mcp",
    expiresAt: new Date(Date.now() + 60_000),
    usedAt: null,
  };
  const req = {
    clientId: CLIENT,
    redirectUri: REDIRECT,
    verifier: p.verifier,
    resource: undefined,
  };

  it("a used code is a replay, whatever else is right", () => {
    expect(codeExchangeProblem({ ...code, usedAt: new Date() }, req, new Date())).toBe("replayed");
  });

  it("an expired code or another client's code is refused", () => {
    expect(
      codeExchangeProblem({ ...code, expiresAt: new Date(Date.now() - 1) }, req, new Date()),
    ).toBe("expired");
    expect(codeExchangeProblem(code, { ...req, clientId: "oac_other" }, new Date())).toBe(
      "wrong_client",
    );
  });

  it("a rotated refresh token is a replay; a revoked or expired one or another client's is refused", () => {
    const t = {
      clientId: CLIENT,
      expiresAt: new Date(Date.now() + REFRESH_TOKEN_TTL_MS),
      usedAt: null,
      revokedAt: null,
    };
    expect(refreshProblem(t, CLIENT, new Date())).toBeNull();
    expect(refreshProblem({ ...t, usedAt: new Date() }, CLIENT, new Date())).toBe("replayed");
    expect(refreshProblem({ ...t, revokedAt: new Date() }, CLIENT, new Date())).toBe("revoked");
    expect(refreshProblem({ ...t, expiresAt: new Date(Date.now() - 1) }, CLIENT, new Date())).toBe(
      "expired",
    );
    expect(refreshProblem(t, "oac_thief", new Date())).toBe("wrong_client");
  });

  it("a refresh can narrow its scopes, never add one", () => {
    expect(refreshScopes(undefined, CATALOGUE)).toEqual({ ok: true, scopes: CATALOGUE });
    expect(refreshScopes("billing.read", CATALOGUE)).toEqual({
      ok: true,
      scopes: ["billing.read"],
    });
    expect(refreshScopes("billing.read", ["bookings.with_confirmation"]).ok).toBe(false);
  });
});

describe("grants: every refusal (switch off, revoked, scope missing, region unknown, consent missing)", () => {
  const now = new Date();
  const g: StoredGrant = {
    id: "oag_1",
    userId: "u1",
    tenantId: "ten_a",
    clientId: CLIENT,
    scopes: ["billing.read"],
    resource: "https://mcp.academorix.com/mcp",
    expiresAt: new Date(now.getTime() + 86_400_000),
    revokedAt: null,
  };
  const live = { now, memberTenant: "ten_a", flagOn: true, regionProblem: null };

  it("a live grant passes", () => expect(grantRefusal(g, live)).toBeNull());
  it("consent missing", () => expect(grantRefusal(null, live)).toBe("consent_missing"));
  it("grant revoked", () =>
    expect(grantRefusal({ ...g, revokedAt: now }, live)).toBe("grant_revoked"));
  it("grant expired", () =>
    expect(grantRefusal({ ...g, expiresAt: new Date(now.getTime() - 1) }, live)).toBe(
      "grant_expired",
    ));
  it("switch off", () => expect(grantRefusal(g, { ...live, flagOn: false })).toBe("switch_off"));
  it("region unknown", () =>
    expect(grantRefusal(g, { ...live, regionProblem: "unknown" })).toBe("region_unknown"));
  it("scope missing", () =>
    expect(grantRefusal(g, { ...live, needsScope: "bookings.with_confirmation" })).toBe(
      "scope_missing",
    ));
  it("no longer a member", () =>
    expect(grantRefusal(g, { ...live, memberTenant: null })).toBe("not_member"));
  it("a cross-tenant use: the member resolved to another academy", () =>
    expect(grantRefusal(g, { ...live, memberTenant: "ten_b" })).toBe("wrong_academy"));

  it("the region must be in the registry and served by this cell", () => {
    const cell = { id: "qa", status: "live" };
    const lookup = (id: string) =>
      ({ qa: { id: "qa", status: "live" }, ae: { id: "ae", status: "coming_soon" } })[id];
    expect(regionProblem("qa", cell, lookup)).toBeNull();
    expect(regionProblem("zz", cell, lookup)).toBe("unknown");
    expect(regionProblem(null, cell, lookup)).toBe("unknown");
    expect(regionProblem("ae", cell, lookup)).toBe("not_served");
  });
});

describe("safety lines: what can never be a scope", () => {
  it("the connector catalogue holds no forbidden word", () => {
    expect(scopeCatalogueProblem(AI_CONNECTOR_SCOPES)).toBeNull();
  });

  it.each([
    "payments.pay",
    "finance.refund",
    "iam.permissions",
    "reports.export",
    "people.delete",
    "messages.mass",
    "messages.send",
    "medical.read",
    "safeguarding.read",
    "pickup.release",
    "documents.read",
    "signatures.sign",
    "payroll.read",
    "bank.details",
    "consents.write",
    "secrets.read",
    "admin",
  ])("%s is never a scope", (s) => {
    expect(scopeCatalogueProblem([s])).not.toBeNull();
    expect(requestedScopes(s, [s]).ok).toBe(false);
  });

  it("no scope can open a never-tool service's area", () => {
    // NEVER_TOOL_SERVICES holds Encore service names (`messaging`), the area a scope would name.
    for (const svc of NEVER_TOOL_SERVICES)
      expect(scopeCatalogueProblem([`${svc}.read`]), svc).not.toBeNull();
    expect(NEVER_SCOPE_WORDS.length).toBeGreaterThan(15);
  });

  it("the person keeps at least one offered scope and nothing else", () => {
    expect(chosenScopes([], CATALOGUE)).toEqual({ ok: false, reason: "none" });
    expect(chosenScopes(["payments.pay"], CATALOGUE)).toEqual({ ok: false, reason: "not_offered" });
    expect(chosenScopes(["billing.read", "billing.read"], CATALOGUE)).toEqual({
      ok: false,
      reason: "not_offered",
    });
    expect(chosenScopes(["billing.read"], CATALOGUE)).toEqual({
      ok: true,
      scopes: ["billing.read"],
    });
  });
});

describe("clients", () => {
  it("validates a registration: exact redirects, code + refresh only, contacts dropped", () => {
    const ok = clientMetadataFrom(
      {
        client_name: "Cursor‮<b>",
        redirect_uris: ["com.example.assistant:/oauth/callback", "http://127.0.0.1:3000/cb"],
        grant_types: ["authorization_code", "refresh_token"],
        response_types: ["code"],
        token_endpoint_auth_method: "none",
        contacts: ["someone@example.test"],
        logo_uri: "https://evil.example/logo.png",
      },
      { kind: "dynamic" },
    );
    const meta = ok.ok ? ok.metadata : null;
    expect(meta?.name).toBe("Cursor b");
    expect(JSON.stringify(meta)).not.toContain("example.test");
    expect(JSON.stringify(meta)).not.toContain("logo");
    const bad = (m: object) => clientMetadataFrom(m, { kind: "dynamic" }).ok;
    expect(bad({ redirect_uris: [] })).toBe(false);
    expect(bad({ redirect_uris: ["https://*.evil.example/cb"] })).toBe(false);
    expect(bad({ redirect_uris: ["https://a.example/cb#x"] })).toBe(false);
    expect(bad({ redirect_uris: ["http://evil.example/cb"] })).toBe(false);
    expect(bad({ redirect_uris: ["javascript:alert(1)"] })).toBe(false);
    // Only https, loopback http or a reverse-domain private-use scheme (RFC 8252 §7.1).
    for (const r of [
      "mailto:someone@example.com",
      "intent://cb#Intent;scheme=x;end",
      "intent:/cb",
      "ftp://example.com/cb",
      "ws://127.0.0.1:3000/cb",
      "cursor://anysphere.cursor-mcp/oauth/callback",
      "myapp:/cb",
    ])
      expect(bad({ redirect_uris: ["https://a.example/cb", r] }), r).toBe(false);
    expect(bad({ redirect_uris: ["https://a.example/cb"], grant_types: ["implicit"] })).toBe(false);
    expect(
      bad({
        redirect_uris: ["https://a.example/cb"],
        grant_types: ["client_credentials", "authorization_code"],
      }),
    ).toBe(false);
    expect(bad({ redirect_uris: ["https://a.example/cb"], response_types: ["token"] })).toBe(false);
    expect(
      bad({
        redirect_uris: ["https://a.example/cb"],
        token_endpoint_auth_method: "private_key_jwt",
      }),
    ).toBe(false);
    expect(
      bad({ redirect_uris: Array.from({ length: 11 }, (_, i) => `https://a.example/${i}`) }),
    ).toBe(false);
  });

  it("a metadata document names itself and is public", () => {
    const doc = { client_id: CLIENT, client_name: "Claude", redirect_uris: [REDIRECT] };
    expect(clientMetadataFrom(doc, { kind: "metadata_document", documentUrl: CLIENT }).ok).toBe(
      true,
    );
    expect(
      clientMetadataFrom(
        { ...doc, client_id: "https://evil.example/c.json" },
        { kind: "metadata_document", documentUrl: CLIENT },
      ).ok,
    ).toBe(false);
    expect(
      clientMetadataFrom(
        { ...doc, token_endpoint_auth_method: "client_secret_basic" },
        { kind: "metadata_document", documentUrl: CLIENT },
      ).ok,
    ).toBe(false);
  });

  it("a metadata document address is https with a path, a host name and nothing else", () => {
    expect(metadataDocumentUrl(CLIENT)).toBe(CLIENT);
    for (const bad of [
      "http://claude.ai/c.json",
      "https://claude.ai",
      "https://claude.ai/",
      "https://claude.ai/c.json?x=1",
      "https://claude.ai/c.json#x",
      "https://user@claude.ai/c.json",
      "https://claude.ai:8443/c.json",
      "https://127.0.0.1/c.json",
      "https://[::1]/c.json",
      "https://localhost/c.json",
      "https://metadata.internal/c.json",
      "https://claude.ai/a/../c.json",
      "oac_123",
    ])
      expect(metadataDocumentUrl(bad), bad).toBeNull();
  });

  it("internal addresses are never fetched", () => {
    for (const ip of [
      "127.0.0.1",
      "10.1.2.3",
      "172.16.0.1",
      "192.168.1.1",
      "169.254.169.254",
      "100.64.0.1",
      "0.0.0.0",
      "224.0.0.1",
      "::1",
      "::",
      "fd00::1",
      "fe80::1",
      "::ffff:10.0.0.1",
      "not-an-ip",
    ])
      expect(isInternalAddress(ip), ip).toBe(true);
    for (const ip of ["104.18.1.1", "2606:4700::1111", "::ffff:8.8.8.8"])
      expect(isInternalAddress(ip), ip).toBe(false);
  });

  it("the screen names the proved address, or says it is an app on this device", () => {
    expect(
      clientDomain({ id: CLIENT, kind: "metadata_document", redirectUris: [REDIRECT] }),
    ).toEqual({
      domain: "claude.ai",
      device: false,
    });
    expect(
      clientDomain({
        id: "oac_1",
        kind: "dynamic",
        redirectUris: ["https://chatgpt.com/connector/cb"],
      }),
    ).toEqual({
      domain: "chatgpt.com",
      device: false,
    });
    expect(
      clientDomain({
        id: "oac_1",
        kind: "dynamic",
        redirectUris: ["cursor://x/cb", "http://127.0.0.1:1/cb"],
      }),
    ).toEqual({ domain: null, device: true });
    expect(
      connectorClientKey({ id: CLIENT, kind: "metadata_document", redirectUris: [REDIRECT] }),
    ).toBe("claude.ai");
    expect(
      connectorClientKey({ id: "oac_ab12", kind: "dynamic", redirectUris: [REDIRECT] }),
    ).toMatch(/^[a-z0-9][a-z0-9._-]{1,63}$/);
  });

  it("client authentication follows the registration", () => {
    const form = (o: Record<string, string>) => new Map(Object.entries(o));
    const pub: { authMethod: "none"; secretHash: null } = { authMethod: "none", secretHash: null };
    const secret = "s3cret-value";
    const conf: { authMethod: "client_secret_basic"; secretHash: string } = {
      authMethod: "client_secret_basic",
      secretHash: tokenHash(secret),
    };
    const none = clientCredentials(undefined, form({ client_id: "oac_1" }));
    expect(none.ok && clientAuthenticated(pub, none)).toBe(true);
    const basic = clientCredentials(
      `Basic ${Buffer.from(`oac_1:${secret}`).toString("base64")}`,
      form({}),
    );
    expect(basic.ok && basic.clientId).toBe("oac_1");
    expect(basic.ok && clientAuthenticated(conf, basic)).toBe(true);
    expect(basic.ok && clientAuthenticated(pub, basic)).toBe(false);
    const wrong = clientCredentials(
      `Basic ${Buffer.from("oac_1:nope").toString("base64")}`,
      form({}),
    );
    expect(wrong.ok && clientAuthenticated(conf, wrong)).toBe(false);
    // A confidential client can't fall back to presenting no secret.
    expect(none.ok && clientAuthenticated(conf, none)).toBe(false);
    // Two methods at once, or a form id the header contradicts.
    expect(
      clientCredentials(
        `Basic ${Buffer.from("oac_1:x").toString("base64")}`,
        form({ client_secret: "x" }),
      ).ok,
    ).toBe(false);
    expect(
      clientCredentials(
        `Basic ${Buffer.from("oac_1:x").toString("base64")}`,
        form({ client_id: "oac_2" }),
      ).ok,
    ).toBe(false);
    expect(clientCredentials(undefined, form({})).ok).toBe(false);
  });
});

describe("forms, claims and keys", () => {
  it("a parameter sent twice is refused", () => {
    expect(parseParams("a=1&b=2").ok).toBe(true);
    expect(parseParams("a=1&a=2")).toEqual({ ok: false, duplicate: "a" });
  });

  it("claims are read only when every one is there", () => {
    const c = {
      iss: "https://auth.academorix.com",
      sub: "usr_1",
      aud: "https://mcp.academorix.com/mcp",
      client_id: CLIENT,
      scope: "billing.read",
      jti: "j1",
      iat: 1,
      exp: 2,
      tid: "ten_a",
      gid: "oag_1",
    };
    expect(accessTokenClaims(c)).toEqual(c);
    expect(accessTokenClaims({ ...c, tid: undefined })).toBeNull();
    expect(accessTokenClaims({ ...c, aud: ["a", "b"] })).toBeNull();
    expect(accessTokenClaims("x")).toBeNull();
  });

  it("a signing key is an Ed25519 private JWK or nothing", () => {
    expect(parseSigningJwk(undefined)).toBeNull();
    expect(parseSigningJwk("not json")).toBeNull();
    expect(parseSigningJwk(JSON.stringify({ kty: "RSA", n: "x", e: "AQAB" }))).toBeNull();
    expect(parseSigningJwk(JSON.stringify({ kty: "OKP", crv: "Ed25519", x: "pub" }))).toBeNull();
    expect(
      parseSigningJwk(JSON.stringify({ kty: "OKP", crv: "Ed25519", x: "pub", d: "priv" })),
    ).toEqual({
      kty: "OKP",
      crv: "Ed25519",
      x: "pub",
      d: "priv",
    });
  });

  it("lifetimes: a code 2 minutes, an access token 10 minutes, a refresh token 30 days", () => {
    expect(CODE_TTL_MS).toBe(120_000);
    expect(ACCESS_TOKEN_TTL_S).toBe(600);
    expect(REFRESH_TOKEN_TTL_MS).toBe(30 * 86_400_000);
  });
});

describe("where the server lives", () => {
  const prod: { name: "production"; authUrl: string; apiBaseUrl: string } = {
    name: "production",
    authUrl: "https://auth.academorix.com",
    apiBaseUrl: "https://api.academorix.com",
  };

  it("the issuer is the sign-in host, or the API where no Worker fronts it", () => {
    expect(oauthIssuer(prod)).toBe("https://auth.academorix.com");
    expect(oauthIssuer({ ...prod, name: "local", apiBaseUrl: "http://127.0.0.1:4000/" })).toBe(
      "http://127.0.0.1:4000",
    );
    expect(authorizationEndpoint(prod)).toBe("https://auth.academorix.com/oauth/authorize");
  });

  it("metadata: S256 only, code only, the registration and revocation endpoints", () => {
    const m = serverMetadata(prod);
    expect(m.code_challenge_methods_supported).toEqual(["S256"]);
    expect(m.response_types_supported).toEqual(["code"]);
    expect(m.grant_types_supported).toEqual(["authorization_code", "refresh_token"]);
    expect(m.token_endpoint).toBe("https://auth.academorix.com/oauth/token");
    expect(m.registration_endpoint).toBe("https://auth.academorix.com/oauth/register");
    expect(m.client_id_metadata_document_supported).toBe(true);
    // The area scopes only (ACA-2716): the v1 billing scopes belong to the pasted connector token.
    expect(m.scopes_supported).toEqual([...AI_CONNECTOR_AREA_SCOPES]);
    expect(m.scopes_supported).not.toContain("billing.read");
  });

  it("production stays dark: no machine endpoint answers there", () => {
    expect(OAUTH_DISCOVERY_ON.production).toBe(false);
    expect(OAUTH_DISCOVERY_ON.staging).toBe(true);
  });
});

describe("consentDecider: only a person's own first-party session presses Allow (ACA-2726)", () => {
  const browser = {
    method: "session_cookie",
    sessionID: "ses_1",
    sessionClient: null,
    originAllowed: true,
    originPresent: true,
    supportSession: false,
    purpose: null,
  };
  const phone = {
    ...browser,
    method: "bearer",
    sessionClient: "mobile",
    originAllowed: false,
    originPresent: false,
  };

  it("the browser on the sign-in host's own page decides", () =>
    expect(consentDecider(browser)).toEqual({ ok: true, via: "browser" }));

  it("another site's page can't decide with the browser's cookie", () =>
    expect(consentDecider({ ...browser, originAllowed: false })).toEqual({
      ok: false,
      refusal: "origin",
    }));

  it("the phone app's own session decides, with no Origin (a native app sends none)", () =>
    expect(consentDecider(phone)).toEqual({ ok: true, via: "phone_app" }));

  it("the phone app's session carried by another site's page is refused (its Origin)", () =>
    expect(consentDecider({ ...phone, originPresent: true })).toEqual({
      ok: false,
      refusal: "origin",
    }));

  it("an OAuth access token's AuthData (no session) never decides: the assistant can't approve itself", () =>
    expect(consentDecider({ ...phone, sessionID: null })).toEqual({
      ok: false,
      refusal: "browser_only",
    }));

  it("a workflow's AuthData (a purpose) never decides, even with a session id", () =>
    expect(consentDecider({ ...phone, purpose: "ai.workflow.coach_brief" })).toEqual({
      ok: false,
      refusal: "browser_only",
    }));

  it("a bearer that isn't the phone app's session is refused (the desktop app, an unmarked one)", () => {
    expect(consentDecider({ ...phone, sessionClient: "desktop" })).toEqual({
      ok: false,
      refusal: "browser_only",
    });
    expect(consentDecider({ ...phone, sessionClient: null })).toEqual({
      ok: false,
      refusal: "browser_only",
    });
  });

  it("a JWT or an API key is refused, whatever its session row says", () => {
    expect(consentDecider({ ...phone, method: "jwt" })).toMatchObject({ ok: false });
    expect(consentDecider({ ...phone, method: "api_key" })).toMatchObject({ ok: false });
  });

  it("the phone app's session marker never stands in for a browser's Origin", () =>
    expect(consentDecider({ ...browser, sessionClient: "mobile", originAllowed: false })).toEqual({
      ok: false,
      refusal: "origin",
    }));

  it("a support session is refused first, on either way in", () => {
    expect(consentDecider({ ...browser, supportSession: true })).toEqual({
      ok: false,
      refusal: "support_session",
    });
    expect(consentDecider({ ...phone, supportSession: true })).toEqual({
      ok: false,
      refusal: "support_session",
    });
  });
});

// --- ACA-2736: signing keys reading the reserved "unset" ------------------------------------------

describe('OAuth signing keys reading "unset" (ACA-2736)', () => {
  const KEY = JSON.stringify({ kty: "OKP", crv: "Ed25519", x: "pub", d: "priv" });
  const OLD = JSON.stringify({ kty: "OKP", crv: "Ed25519", x: "pub-old", d: "priv-old" });

  it('a current key reading "unset" fails closed: temporarily unavailable, nothing issued', () => {
    expect(parseSigningJwk("unset")).toBeNull();
    expect(signingKeyPlan({ current: "unset", previous: undefined, local: false })).toEqual({
      kind: "unavailable",
    });
    // A previous key never stands in for the current one.
    expect(signingKeyPlan({ current: "unset", previous: OLD, local: false })).toEqual({
      kind: "unavailable",
    });
    expect(signingKeyPlan({ current: "", previous: "unset", local: false })).toEqual({
      kind: "unavailable",
    });
  });

  it('a previous key reading "unset" means there is none', () => {
    expect(signingKeyPlan({ current: KEY, previous: "unset", local: false })).toEqual({
      kind: "configured",
      current: { kty: "OKP", crv: "Ed25519", x: "pub", d: "priv" },
      previous: null,
    });
  });

  it("both really set: the current key signs and the previous one still verifies", () => {
    expect(signingKeyPlan({ current: KEY, previous: OLD, local: false })).toEqual({
      kind: "configured",
      current: { kty: "OKP", crv: "Ed25519", x: "pub", d: "priv" },
      previous: { kty: "OKP", crv: "Ed25519", x: "pub-old", d: "priv-old" },
    });
  });

  it("local runs and tests make a key of the process instead", () => {
    expect(signingKeyPlan({ current: "unset", previous: "unset", local: true })).toEqual({
      kind: "local",
    });
  });

  it("only the exact value is the sentinel (anything else is parsed, and malformed is nothing)", () => {
    expect(parseSigningJwk("Unset")).toBeNull(); // not JSON: malformed, so still no key
    expect(signingKeyPlan({ current: " unset", previous: undefined, local: false })).toEqual({
      kind: "unavailable",
    });
  });
});
