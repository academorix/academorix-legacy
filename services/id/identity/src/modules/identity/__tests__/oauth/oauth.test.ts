import { createHash, randomBytes } from "node:crypto";

import { fromPublicId } from "@academorix/db";
import { AI_CONNECTOR_AREA_SCOPES } from "@academorix/domain";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { assistant, config, identity, tenancy } from "~encore/clients";

import type { AuthData } from "../../../../../../../platform/service-kit/auth-data";
import { envConfig } from "../../../../../../../platform/service-kit/env-config";
import {
  authAs,
  idem,
  outcomeOf,
  testSlug,
} from "../../../../../../../platform/service-kit/testing";
import { grantAcademyMatches } from "../../../../../../../academorix/assistant/src/modules/ai_consent/functions/security/deputy-rules";
import { auditRecorded } from "../../../../../../../platform/audit/src/infra/topics";
import { operatorWithCapabilities } from "../../../../../../../platform/support/src/contracts/testing/test-world";
import { resolveAuth } from "../../services/auth.service";
import { getAuth } from "../../services/better-auth.service";
import { db } from "../../../../database/database";
import {
  authorizeDeps,
  oauthConsentFor,
  oauthDecisionFor,
  oauthOriginAllowed,
} from "../../actions/oauth/authorize";
import { clientDeps } from "../../actions/oauth/clients";
import { oauthIssuer, oauthResources } from "../../actions/oauth/config";
import { introspectToken, revokeOwnGrant } from "../../actions/oauth/grants";
import { tokenHash } from "../../actions/oauth/rules";
import { grantStanding, oauthDeps } from "../../actions/oauth/standing";
import { createGrant, getGrant, grantsOfUser, purgeEnded } from "../../actions/oauth/store";
import {
  metadataAnswer,
  registerAnswer,
  revokeAnswer,
  tokenAnswer,
} from "../../actions/oauth/token";

/*
 * The OAuth 2.1 authorization server end to end over its database (ACA-2714, risk HIGH; threat
 * model apps/academorix/docs/src/internal/security/threat-model-ai-surface.md, threats CD, SA, RP, TI, SL). Encore test, written
 * to run with the identity suite. Every credential is made per run; nothing is a fixed value.
 *
 * Covered: the whole flow (consent, Allow, code, tokens, refresh, introspection, revoke); PKCE
 * downgrade; redirect mismatch; code and refresh token replay (the family is revoked); a
 * cross-tenant token; tenant isolation of the grants; the refusals (switch off, grant revoked,
 * scope missing, region unknown, consent missing); self-approval (no bearer but the phone app's
 * own session, no API key, OAuth token, workflow, support session or request parameter can
 * approve); the phone app's consent sheet (ACA-2726); the safety-line denylist (a forbidden scope
 * is never offered or granted); registration and client authentication. ACA-2716: area scopes
 * only, and introspection answers the overlap of the four layers (a scope out of force is dropped
 * at once). ACA-2895: the client is the one this server registered (an id a registration sends is
 * ignored), client facts answer its origins, and a blocked client that registers again from the
 * same origin is offered nothing at consent until the operator unblocks it.
 */

const password = randomBytes(18).toString("base64url");
const CHROME =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36";
const CLIENT_DOC = "https://assistant.example.com/oauth/client.json";
const REDIRECT = "https://assistant.example.com/oauth/callback";
const PAGE = () => new URL(envConfig().authUrl).origin;

const operator: AuthData = {
  ...authAs({ tenantID: null, name: "Platform Operator", operator: true }),
  secondFactor: "totp",
};

const realDeps = { ...oauthDeps };
const realClientDeps = { ...clientDeps };
const realAuthorizeDeps = { ...authorizeDeps };
afterEach(() => {
  Object.assign(oauthDeps, realDeps);
  Object.assign(clientDeps, realClientDeps);
  Object.assign(authorizeDeps, realAuthorizeDeps);
  vi.restoreAllMocks();
});

/** The assistant's offer and the academy AI switch, as a connected guardian would see them. */
function assistantOpen() {
  oauthDeps.aiOn = async () => true;
  // ACA-2895: the operator's block list is empty unless a test uses the real one.
  oauthDeps.clientBlocked = async () => false;
  oauthDeps.offeredScopes = async () => AI_CONNECTOR_AREA_SCOPES;
  oauthDeps.scopesInEffect = async () => AI_CONNECTOR_AREA_SCOPES;
}

/** The client's metadata document, served from memory (no network in tests). */
function serveClientDocument(doc: Record<string, unknown> = {}) {
  clientDeps.fetchMetadataDocument = async (url: string) =>
    url === CLIENT_DOC
      ? {
          client_id: CLIENT_DOC,
          client_name: "Example Assistant",
          redirect_uris: [REDIRECT],
          ...doc,
        }
      : null;
}

const pkce = () => {
  const verifier = randomBytes(32).toString("base64url");
  return { verifier, challenge: createHash("sha256").update(verifier).digest("base64url") };
};

function authorizeQuery(over: Record<string, string | null> = {}, challenge = pkce().challenge) {
  const base: Record<string, string> = {
    response_type: "code",
    client_id: CLIENT_DOC,
    redirect_uri: REDIRECT,
    code_challenge: challenge,
    code_challenge_method: "S256",
    state: randomBytes(8).toString("hex"),
    scope: "family.read family.book",
    resource: oauthResources(envConfig())[0] ?? "",
  };
  const u = new URLSearchParams();
  for (const [k, v] of Object.entries({ ...base, ...over })) if (v !== null) u.set(k, v);
  return `?${u.toString()}`;
}

async function academy(tag: string): Promise<string> {
  const { tenantId } = await tenancy.provisionTenant({
    businessType: "academy",
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [],
    flags: {},
    scopeConfig: { enabled: ["academy", "team"] },
    accountId: null,
    accountName: "OAuth group",
    slug: testSlug(tag),
    name: `OAuth Academy ${tag}`,
  });
  return tenantId;
}

const flag = (tenantId: string, value: boolean | null) =>
  config.setFlagOverride(
    { idempotencyKey: idem(), layer: "tenant", tenantId, key: "ai.oauth", value, reason: "test" },
    { authData: operator },
  );

/** A person signed in from a browser, a family member of each academy, the first one active. */
async function person(tag: string, tenantIds: string[]) {
  const email = `${testSlug(tag)}@example.test`;
  const user = await identity.createUser({
    email,
    name: "Olive Auth",
    password,
    givenName: "Olive",
    familyName: "Auth",
  });
  for (const tenantId of tenantIds)
    await identity.addMembership({ userId: user.userId, tenantId, personas: ["family"] });
  const token = (
    await getAuth().api.signInEmail({
      body: { email, password },
      headers: new Headers({ "user-agent": CHROME }),
    })
  ).token;
  const first = tenantIds[0];
  if (first)
    await identity.switchTenant(
      { idempotencyKey: idem(), tenantId: first },
      { authData: await resolveAuth({ authorization: `Bearer ${token}` }) },
    );
  return { token, userId: user.userId, uuid: fromPublicId("user", user.userId) };
}

/** The session's own cookie, exactly as a browser holds it. */
async function cookieOf(token: string): Promise<string> {
  const r = await getAuth().api.updateUser({
    headers: new Headers({ authorization: `Bearer ${token}` }),
    body: { name: "Olive Auth" },
    returnHeaders: true,
  });
  for (const c of r.headers.getSetCookie()) {
    const pair = (c.split(";")[0] ?? "").trim();
    if (pair.slice(0, pair.indexOf("=")).endsWith("session_token")) return pair;
  }
  throw new Error("the session cookie was not set");
}

/** The person as their browser presents them: the cookie through the real auth handler. */
async function browser(token: string): Promise<AuthData> {
  const a = await resolveAuth({ cookie: await cookieOf(token) });
  expect(a.method).toBe("session_cookie");
  return a;
}

/** The session proved an authenticator code just now (a write scope needs it, ACA-2715). */
async function steppedUp(a: AuthData): Promise<AuthData> {
  await db.exec`
    UPDATE "session" SET "secondFactor" = 'totp', "secondFactorAt" = now()
    WHERE id = ${a.sessionID ?? ""}`;
  return { ...a, secondFactor: "totp", secondFactorAt: new Date().toISOString() };
}

/** Consent, Allow, and the code from the redirect. */
async function allow(
  a: AuthData,
  p = pkce(),
  scopes = ["family.read"],
  over: Record<string, string | null> = {},
) {
  const query = authorizeQuery(over, p.challenge);
  const view = await oauthConsentFor(a, query, PAGE());
  expect(view.outcome).toBe("consent");
  const { redirectUrl } = await oauthDecisionFor(
    a,
    { query, allow: true, scopes, academyId: view.academy?.id ?? "" },
    PAGE(),
  );
  const back = new URL(redirectUrl);
  expect(back.origin + back.pathname).toBe(REDIRECT);
  expect(back.searchParams.get("state")).toBe(new URLSearchParams(query).get("state"));
  expect(back.searchParams.get("iss")).toBe(oauthIssuer(envConfig()));
  const code = back.searchParams.get("code") ?? "";
  expect(code).not.toBe("");
  return { code, verifier: p.verifier, query };
}

const form = (o: Record<string, string>) => new URLSearchParams(o).toString();

async function exchange(code: string, verifier: string | null, over: Record<string, string> = {}) {
  return tokenAnswer(
    form({
      grant_type: "authorization_code",
      code,
      redirect_uri: REDIRECT,
      client_id: CLIENT_DOC,
      ...(verifier !== null ? { code_verifier: verifier } : {}),
      ...over,
    }),
    undefined,
  );
}

const bodyOf = (a: { body: unknown }): Record<string, unknown> =>
  typeof a.body === "object" && a.body !== null ? Object.fromEntries(Object.entries(a.body)) : {};

const str = (v: unknown): string => (typeof v === "string" ? v : "");

async function tokens(a: AuthData) {
  const { code, verifier } = await allow(a);
  const r = await exchange(code, verifier);
  expect(r.status).toBe(200);
  const b = bodyOf(r);
  return { access: str(b.access_token), refresh: str(b.refresh_token), code, verifier };
}

const resource = () => oauthResources(envConfig())[0] ?? "";

let tA = "";
let tB = "";

beforeAll(async () => {
  tA = await academy("oa-a");
  tB = await academy("oa-b");
  await flag(tA, true);
  await flag(tB, true);
});

describe("the whole flow", () => {
  it("consent names the client, its address, the academy and the scopes; Allow gives a code; the code gives tokens", async () => {
    assistantOpen();
    serveClientDocument();
    const p = await person("oa-flow", [tA]);
    const a = await browser(p.token);
    const view = await oauthConsentFor(a, authorizeQuery(), PAGE());
    expect(view).toMatchObject({
      outcome: "consent",
      client: {
        id: CLIENT_DOC,
        name: "Example Assistant",
        domain: "assistant.example.com",
        device: false,
      },
      academy: { id: tA },
      scopes: ["family.read", "family.book"],
      expiresInDays: 90,
      replaces: false,
      // ACA-2715: family.book acts, so Allow with it kept asks "Confirm it's you" first.
      writeScopes: ["family.book"],
      signIn: null,
      stepUp: { needed: "writes", strong: false, minutes: 10 },
    });
    const t = await tokens(a);
    expect(t.access.split(".")).toHaveLength(3);
    expect(t.refresh.startsWith("oart_")).toBe(true);
    const seen = await introspectToken(t.access, resource());
    expect(seen).toMatchObject({
      active: true,
      tenantId: tA,
      userId: p.userId,
      scopes: ["family.read"],
    });
    expect(seen.authData?.tenantID).toBe(tA);
    expect(seen.authData?.sessionID).toBeNull();
    // Refresh rotates: a new pair, the old refresh token spent.
    const r = await tokenAnswer(
      form({ grant_type: "refresh_token", refresh_token: t.refresh, client_id: CLIENT_DOC }),
      undefined,
    );
    expect(r.status).toBe(200);
    expect(str(bodyOf(r).refresh_token)).not.toBe(t.refresh);
  });

  it("only hashes are stored: no code, refresh token or access token in the clear", async () => {
    assistantOpen();
    serveClientDocument();
    const p = await person("oa-hash", [tA]);
    const t = await tokens(await browser(p.token));
    const hit = await db.queryRow<{ n: number }>`
      SELECT count(*)::int AS n FROM oauth_tokens WHERE id = ${t.refresh} OR id = ${t.access}`;
    expect(hit?.n).toBe(0);
    const code = await db.queryRow<{
      n: number;
    }>`SELECT count(*)::int AS n FROM oauth_codes WHERE code_hash = ${t.code}`;
    expect(code?.n).toBe(0);
    const hashed = await db.queryRow<{ n: number }>`
      SELECT count(*)::int AS n FROM oauth_tokens WHERE id = ${tokenHash(t.refresh)}`;
    expect(hashed?.n).toBe(1);
  });

  it("every issue, refresh and revoke is audited with ids only", async () => {
    assistantOpen();
    serveClientDocument();
    const spy = vi.spyOn(auditRecorded, "publish");
    const p = await person("oa-audit", [tA]);
    const t = await tokens(await browser(p.token));
    const r = await tokenAnswer(
      form({ grant_type: "refresh_token", refresh_token: t.refresh, client_id: CLIENT_DOC }),
      undefined,
    );
    const next = str(bodyOf(r).refresh_token);
    await revokeAnswer(form({ token: next, client_id: CLIENT_DOC }), undefined);
    const actions = spy.mock.calls.map(([m]) => m.action);
    for (const want of [
      "oauth.grant_issued",
      "oauth.token_issued",
      "oauth.token_refreshed",
      "oauth.token_revoked",
    ])
      expect(actions, want).toContain(want);
    const text = JSON.stringify(spy.mock.calls);
    for (const secret of [t.access, t.refresh, t.code, t.verifier, next, REDIRECT])
      expect(text).not.toContain(secret);
    expect(spy.mock.calls.every(([m]) => m.tenantId === tA)).toBe(true);
    expect((await introspectToken(t.access, resource())).active).toBe(false);
  });

  it("a replay is audited", async () => {
    assistantOpen();
    serveClientDocument();
    const spy = vi.spyOn(auditRecorded, "publish");
    const p = await person("oa-audit2", [tA]);
    const { code, verifier } = await allow(await browser(p.token));
    await exchange(code, verifier);
    await exchange(code, verifier);
    expect(spy.mock.calls.map(([m]) => m.action)).toContain("oauth.replay_refused");
  });
});

describe("PKCE downgrade", () => {
  it.each([
    ["no challenge", { code_challenge: null }],
    ["plain", { code_challenge_method: "plain" }],
    ["no method", { code_challenge_method: null }],
  ])("%s goes back to the client as invalid_request, and no grant is made", async (_l, over) => {
    assistantOpen();
    serveClientDocument();
    const p = await person("oa-pkce", [tA]);
    const a = await browser(p.token);
    const view = await oauthConsentFor(a, authorizeQuery(over), PAGE());
    expect(view.outcome).toBe("redirect");
    expect(new URL(view.redirectUrl ?? "").searchParams.get("error")).toBe("invalid_request");
    const d = await oauthDecisionFor(
      a,
      { query: authorizeQuery(over), allow: true, scopes: ["family.read"], academyId: tA },
      PAGE(),
    );
    expect(new URL(d.redirectUrl).searchParams.get("code")).toBeNull();
  });

  it("a code exchanged without its verifier, or with another one, is refused", async () => {
    assistantOpen();
    serveClientDocument();
    const p = await person("oa-pkce2", [tA]);
    const a = await browser(p.token);
    const one = await allow(a);
    expect(bodyOf(await exchange(one.code, null)).error).toBe("invalid_grant");
    const two = await allow(a);
    expect(bodyOf(await exchange(two.code, pkce().verifier)).error).toBe("invalid_grant");
  });
});

describe("redirect mismatch", () => {
  it("an unregistered redirect is a page error, never a redirect", async () => {
    assistantOpen();
    serveClientDocument();
    const p = await person("oa-redir", [tA]);
    const a = await browser(p.token);
    for (const r of [`${REDIRECT}/`, `${REDIRECT}?x=1`, "https://evil.example/oauth/callback"])
      expect(await outcomeOf(oauthConsentFor(a, authorizeQuery({ redirect_uri: r }), PAGE()))).toBe(
        "identity_oauth_redirect_mismatch",
      );
  });

  it("a code exchanged with another redirect is refused", async () => {
    assistantOpen();
    serveClientDocument();
    const p = await person("oa-redir2", [tA]);
    const { code, verifier } = await allow(await browser(p.token));
    expect(bodyOf(await exchange(code, verifier, { redirect_uri: `${REDIRECT}/x` })).error).toBe(
      "invalid_grant",
    );
  });

  it("an unknown client is a page error", async () => {
    assistantOpen();
    serveClientDocument();
    const p = await person("oa-redir3", [tA]);
    const a = await browser(p.token);
    expect(
      await outcomeOf(oauthConsentFor(a, authorizeQuery({ client_id: "oac_nobody" }), PAGE())),
    ).toBe("identity_oauth_invalid_client");
  });
});

describe("token replay", () => {
  it("a code used twice is refused and revokes what its first use issued", async () => {
    assistantOpen();
    serveClientDocument();
    const p = await person("oa-replay", [tA]);
    const { code, verifier } = await allow(await browser(p.token));
    const first = await exchange(code, verifier);
    expect(first.status).toBe(200);
    const again = await exchange(code, verifier);
    expect(bodyOf(again).error).toBe("invalid_grant");
    expect((await introspectToken(str(bodyOf(first).access_token), resource())).active).toBe(false);
    const r = await tokenAnswer(
      form({
        grant_type: "refresh_token",
        refresh_token: str(bodyOf(first).refresh_token),
        client_id: CLIENT_DOC,
      }),
      undefined,
    );
    expect(bodyOf(r).error).toBe("invalid_grant");
  });

  it("a refresh token used twice revokes the whole family", async () => {
    assistantOpen();
    serveClientDocument();
    const p = await person("oa-replay2", [tA]);
    const t = await tokens(await browser(p.token));
    const refresh = (value: string) =>
      tokenAnswer(
        form({ grant_type: "refresh_token", refresh_token: value, client_id: CLIENT_DOC }),
        undefined,
      );
    const next = await refresh(t.refresh);
    expect(next.status).toBe(200);
    // The thief (or the client) replays the old one: refused, and the new pair dies with it.
    expect(bodyOf(await refresh(t.refresh)).error).toBe("invalid_grant");
    expect((await introspectToken(str(bodyOf(next).access_token), resource())).active).toBe(false);
    expect(bodyOf(await refresh(str(bodyOf(next).refresh_token))).error).toBe("invalid_grant");
  });

  it("another client can't use a client's code or refresh token", async () => {
    assistantOpen();
    serveClientDocument();
    const reg = await registerAnswer({
      client_name: "Other",
      redirect_uris: ["https://other.example/cb"],
    });
    const other = str(bodyOf(reg).client_id);
    const p = await person("oa-replay3", [tA]);
    const { code, verifier } = await allow(await browser(p.token));
    expect(
      bodyOf(
        await exchange(code, verifier, {
          client_id: other,
          redirect_uri: "https://other.example/cb",
        }),
      ).error,
    ).toBe("invalid_grant");
  });
});

describe("cross-tenant token", () => {
  it("a token for academy A works only in A, whatever the session or a hint says", async () => {
    assistantOpen();
    serveClientDocument();
    const p = await person("oa-cross", [tA, tB]);
    const a = await browser(p.token);
    expect(a.tenantID).toBe(tA);
    const t = await tokens(a);
    // The person moves their session to B: the grant stays A's.
    await identity.switchTenant({ idempotencyKey: idem(), tenantId: tB }, { authData: a });
    const seen = await introspectToken(t.access, resource());
    expect(seen.tenantId).toBe(tA);
    expect(seen.authData?.tenantID).toBe(tA);
    const grant = seen.grantId ? await getGrant(seen.grantId) : null;
    expect(grantAcademyMatches(grant, tB)).toBe(false);
    expect(grantAcademyMatches(grant, tA)).toBe(true);
    // The token is not a credential for the rest of the API, with or without B as a hint.
    expect(await outcomeOf(resolveAuth({ authorization: `Bearer ${t.access}` }))).not.toBe("ok");
    expect(
      await outcomeOf(resolveAuth({ authorization: `Bearer ${t.access}`, tenantHint: tB })),
    ).not.toBe("ok");
  });

  it("a grant for an academy the person doesn't belong to is never usable", async () => {
    assistantOpen();
    const p = await person("oa-cross2", [tA]);
    const now = new Date();
    const { id } = await createGrant({
      userUuid: p.uuid,
      tenantId: tB,
      clientId: CLIENT_DOC,
      scopes: ["family.read"],
      resource: resource(),
      expiresAt: new Date(now.getTime() + 86_400_000),
      signedInWith: "password",
      stepUpAt: null,
      now,
    });
    const s = await grantStanding(await getGrant(id), now);
    expect(s.ok ? "ok" : s.refusal).toBe("not_member");
  });

  it("a token for another resource is refused (audience-bound)", async () => {
    assistantOpen();
    serveClientDocument();
    const p = await person("oa-aud", [tA]);
    const t = await tokens(await browser(p.token));
    expect((await introspectToken(t.access, "https://evil.example/mcp")).refusal).toBe(
      "wrong_audience",
    );
  });

  it("a tenant parameter in the request never chooses the academy", async () => {
    assistantOpen();
    serveClientDocument();
    const p = await person("oa-cross3", [tA, tB]);
    const a = await browser(p.token);
    const pk = pkce();
    const { code, verifier } = await allow(a, pk, ["family.read"], {
      tenant: tB,
      academy: tB,
      tenant_id: tB,
    });
    const r = await exchange(code, verifier);
    expect((await introspectToken(str(bodyOf(r).access_token), resource())).tenantId).toBe(tA);
  });
});

describe("tenant isolation of the grants", () => {
  it("another person's grant is not_found to list or revoke, in any academy", async () => {
    assistantOpen();
    serveClientDocument();
    const owner = await person("oa-iso1", [tA]);
    const other = await person("oa-iso2", [tA, tB]);
    const t = await tokens(await browser(owner.token));
    const grantId = (await introspectToken(t.access, resource())).grantId ?? "";
    const otherAuth = await browser(other.token);
    expect(await outcomeOf(revokeOwnGrant(otherAuth, grantId))).toBe(
      "identity_oauth_grant_not_found",
    );
    expect((await introspectToken(t.access, resource())).active).toBe(true);
  });
});

describe("refusals", () => {
  it("production stays dark: the screen and the decision are not_found, nothing is fetched or stored", async () => {
    assistantOpen();
    const dark = "https://dark.example.com/oauth/client.json";
    const fetched: string[] = [];
    clientDeps.fetchMetadataDocument = async (url: string) => {
      fetched.push(url);
      return { client_id: dark, client_name: "Dark Assistant", redirect_uris: [REDIRECT] };
    };
    const p = await person("oa-dark", [tA]);
    const a = await browser(p.token);
    authorizeDeps.served = () => false;
    const q = authorizeQuery({ client_id: dark });
    expect(await outcomeOf(oauthConsentFor(a, q, PAGE()))).toBe("identity_oauth_not_found");
    expect(
      await outcomeOf(
        oauthDecisionFor(
          a,
          { query: q, allow: true, scopes: ["family.read"], academyId: tA },
          PAGE(),
        ),
      ),
    ).toBe("identity_oauth_not_found");
    // Not even a caller check runs first: a bearer session gets the same answer.
    const asBearer = await resolveAuth({ authorization: `Bearer ${p.token}` });
    expect(await outcomeOf(oauthConsentFor(asBearer, q, PAGE()))).toBe("identity_oauth_not_found");
    expect(fetched).toEqual([]);
    const stored = await db.queryRow<{
      n: number;
    }>`SELECT count(*)::int AS n FROM oauth_clients WHERE id = ${dark}`;
    expect(stored?.n).toBe(0);
    const grants = await db.queryRow<{
      n: number;
    }>`SELECT count(*)::int AS n FROM oauth_grants WHERE user_id = ${p.uuid}`;
    expect(grants?.n).toBe(0);
  });

  it("switch off: the screen says it can't be allowed here, Allow is refused, live tokens stop", async () => {
    assistantOpen();
    serveClientDocument();
    const t3 = await academy("oa-off");
    await flag(t3, true);
    const p = await person("oa-off", [t3]);
    const a = await browser(p.token);
    const t = await tokens(a);
    await flag(t3, false);
    expect((await oauthConsentFor(a, authorizeQuery(), PAGE())).outcome).toBe("closed");
    expect(
      await outcomeOf(
        oauthDecisionFor(
          a,
          { query: authorizeQuery(), allow: true, scopes: ["family.read"], academyId: tA },
          PAGE(),
        ),
      ),
    ).toBe("identity_oauth_off");
    expect((await introspectToken(t.access, resource())).refusal).toBe("switch_off");
    const r = await tokenAnswer(
      form({ grant_type: "refresh_token", refresh_token: t.refresh, client_id: CLIENT_DOC }),
      undefined,
    );
    expect(bodyOf(r).error).toBe("invalid_grant");
  });

  it("the academy's AI switch off is the same as the switch off", async () => {
    assistantOpen();
    serveClientDocument();
    const p = await person("oa-aioff", [tA]);
    const a = await browser(p.token);
    const t = await tokens(a);
    oauthDeps.aiOn = async () => false;
    expect((await introspectToken(t.access, resource())).refusal).toBe("switch_off");
  });

  it("grant revoked: every token stops at once", async () => {
    assistantOpen();
    serveClientDocument();
    const p = await person("oa-rev", [tA]);
    const a = await browser(p.token);
    const t = await tokens(a);
    const grantId = (await introspectToken(t.access, resource())).grantId ?? "";
    await revokeOwnGrant(a, grantId);
    expect((await introspectToken(t.access, resource())).active).toBe(false);
    const r = await tokenAnswer(
      form({ grant_type: "refresh_token", refresh_token: t.refresh, client_id: CLIENT_DOC }),
      undefined,
    );
    expect(bodyOf(r).error).toBe("invalid_grant");
    // Revoking again answers the same (the person's own grant), never another's.
    expect((await revokeOwnGrant(a, grantId)).id).toBe(grantId);
  });

  it("scope missing: Allow with nothing, or with a scope not offered, is refused; a use needing an ungranted scope too", async () => {
    assistantOpen();
    serveClientDocument();
    const p = await person("oa-scope", [tA]);
    const a = await browser(p.token);
    const query = authorizeQuery();
    expect(
      await outcomeOf(
        oauthDecisionFor(a, { query, allow: true, scopes: [], academyId: tA }, PAGE()),
      ),
    ).toBe("identity_oauth_scope_missing");
    expect(
      await outcomeOf(
        oauthDecisionFor(
          a,
          { query, allow: true, scopes: ["payments.pay"], academyId: tA },
          PAGE(),
        ),
      ),
    ).toBe("identity_oauth_scope_missing");
    const t = await tokens(a);
    const grant = await getGrant((await introspectToken(t.access, resource())).grantId ?? "");
    const s = await grantStanding(grant, new Date(), "family.book");
    expect(s.ok ? "ok" : s.refusal).toBe("scope_missing");
  });

  it("region unknown: the screen refuses and live tokens stop", async () => {
    assistantOpen();
    serveClientDocument();
    const p = await person("oa-region", [tA]);
    const a = await browser(p.token);
    const t = await tokens(a);
    oauthDeps.tenantRegion = async () => "zz";
    expect(await outcomeOf(oauthConsentFor(a, authorizeQuery(), PAGE()))).toBe(
      "identity_oauth_region_unknown",
    );
    expect((await introspectToken(t.access, resource())).refusal).toBe("region_unknown");
  });

  it("consent missing: Cancel goes back with access_denied and makes nothing; an unknown grant is never usable", async () => {
    assistantOpen();
    serveClientDocument();
    const p = await person("oa-cancel", [tA]);
    const a = await browser(p.token);
    const before = await db.queryRow<{
      n: number;
    }>`SELECT count(*)::int AS n FROM oauth_grants WHERE user_id = ${p.uuid}`;
    const d = await oauthDecisionFor(a, { query: authorizeQuery(), allow: false }, PAGE());
    const back = new URL(d.redirectUrl);
    expect(back.searchParams.get("error")).toBe("access_denied");
    expect(back.searchParams.get("code")).toBeNull();
    const after = await db.queryRow<{
      n: number;
    }>`SELECT count(*)::int AS n FROM oauth_grants WHERE user_id = ${p.uuid}`;
    expect(after?.n).toBe(before?.n);
    const s = await grantStanding(await getGrant("oag_none"), new Date());
    expect(s.ok ? "ok" : s.refusal).toBe("consent_missing");
  });

  it("nothing to offer this person: the screen is closed", async () => {
    oauthDeps.aiOn = async () => true;
    oauthDeps.offeredScopes = async () => {
      throw new Error("not_found");
    };
    serveClientDocument();
    const p = await person("oa-none", [tA]);
    const view = await oauthConsentFor(await browser(p.token), authorizeQuery(), PAGE());
    expect(view).toMatchObject({ outcome: "closed", closedReason: "not_offered" });
  });
});

describe("self-approval: only the person's own press of Allow makes a grant", () => {
  it("a bearer session, an API key or a support session can't see the screen or decide", async () => {
    assistantOpen();
    serveClientDocument();
    const p = await person("oa-self", [tA]);
    const asBearer = await resolveAuth({ authorization: `Bearer ${p.token}` });
    expect(asBearer.method).not.toBe("session_cookie");
    const q = authorizeQuery();
    expect(
      await outcomeOf(
        oauthDecisionFor(
          asBearer,
          { query: q, allow: true, scopes: ["family.read"], academyId: tA },
          PAGE(),
        ),
      ),
    ).toBe("identity_oauth_browser_only");
    const asKey: AuthData = { ...(await browser(p.token)), method: "api_key" };
    expect(await outcomeOf(oauthConsentFor(asKey, q, PAGE()))).toBe("identity_oauth_browser_only");
    const inSupport: AuthData = {
      ...(await browser(p.token)),
      actingFor: {
        operatorUserID: "usr_op",
        operatorName: "Support",
        grantID: "sag_1",
        grantScope: "academy",
        sessionID: "ims_1",
        special: false,
        expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
      },
    };
    expect(
      await outcomeOf(
        oauthDecisionFor(
          inSupport,
          { query: q, allow: true, scopes: ["family.read"], academyId: tA },
          PAGE(),
        ),
      ),
    ).toBe("identity_not_available_in_support_session");
  });

  it("another site's page can't decide (the Origin must be the sign-in host's)", async () => {
    assistantOpen();
    serveClientDocument();
    const p = await person("oa-origin", [tA]);
    const a = await browser(p.token);
    expect(
      await outcomeOf(
        oauthDecisionFor(
          a,
          { query: authorizeQuery(), allow: true, scopes: ["family.read"], academyId: tA },
          "https://evil.example",
        ),
      ),
    ).toBe("identity_not_available_from_this_page");
    expect(oauthOriginAllowed(undefined, envConfig(), false)).toBe(false);
  });

  it("no request parameter skips the screen: the consent call never returns a code", async () => {
    assistantOpen();
    serveClientDocument();
    const p = await person("oa-prompt", [tA]);
    const view = await oauthConsentFor(
      await browser(p.token),
      authorizeQuery({ prompt: "none", approve: "true", consent: "granted" }),
      PAGE(),
    );
    expect(view.outcome).toBe("consent");
    expect(JSON.stringify(view)).not.toContain("code=");
  });
});

describe("the four layers (ACA-2716)", () => {
  it("introspection answers only the scopes in force for the member now, never more than granted", async () => {
    assistantOpen();
    serveClientDocument();
    const p = await person("oa-layers", [tA]);
    // A write scope needs a fresh factor first (ACA-2715): this session just proved one.
    const a = await steppedUp(await browser(p.token));
    const { code, verifier } = await allow(a, pkce(), ["family.read", "family.book"]);
    const r = await exchange(code, verifier);
    const access = str(bodyOf(r).access_token);
    expect((await introspectToken(access, resource())).scopes).toEqual([
      "family.read",
      "family.book",
    ]);
    // The person's AI permissions went to Read only: the write scope stops at once.
    oauthDeps.scopesInEffect = async () => ["family.read", "schedule.read"];
    const narrowed = await introspectToken(access, resource());
    expect(narrowed).toMatchObject({ active: true, scopes: ["family.read"] });
    // A scope in force that the grant never held is never added.
    expect(narrowed.scopes).not.toContain("schedule.read");
    // The layers can't be read: nothing is in force.
    oauthDeps.scopesInEffect = async () => {
      throw new Error("assistant unavailable");
    };
    expect((await introspectToken(access, resource())).scopes).toEqual([]);
  });

  it("the staff switch off: a staff scope is no longer offered on the consent screen", async () => {
    oauthDeps.aiOn = async () => true;
    oauthDeps.offeredScopes = async () => ["schedule.read", "help.read"];
    oauthDeps.scopesInEffect = async () => ["schedule.read", "help.read"];
    serveClientDocument();
    const p = await person("oa-staff-off", [tA]);
    const a = await browser(p.token);
    const query = authorizeQuery({ scope: "schedule.read attendance.write" });
    const view = await oauthConsentFor(a, query, PAGE());
    expect(view).toMatchObject({ outcome: "consent", scopes: ["schedule.read"] });
    expect(
      await outcomeOf(
        oauthDecisionFor(
          a,
          { query, allow: true, scopes: ["attendance.write"], academyId: tA },
          PAGE(),
        ),
      ),
    ).toBe("identity_oauth_scope_missing");
    // Only a staff scope asked for, and the switch is off: nothing to offer.
    const closed = await oauthConsentFor(a, authorizeQuery({ scope: "attendance.write" }), PAGE());
    expect(closed).toMatchObject({ outcome: "closed", closedReason: "not_offered" });
  });

  it("Allow binds the grant to the academy the screen showed; a switch in another tab refuses it", async () => {
    assistantOpen();
    serveClientDocument();
    const p = await person("oa-tab", [tA, tB]);
    const a = await browser(p.token);
    const query = authorizeQuery();
    const shown = await oauthConsentFor(a, query, PAGE());
    expect(shown.academy?.id).toBe(tA);
    // Another tab moves the session to B after the screen showed A.
    await identity.switchTenant({ idempotencyKey: idem(), tenantId: tB }, { authData: a });
    const moved = await browser(p.token);
    expect(moved.tenantID).toBe(tB);
    const keep = ["family.read"];
    expect(
      await outcomeOf(
        oauthDecisionFor(moved, { query, allow: true, scopes: keep, academyId: tA }, PAGE()),
      ),
    ).toBe("identity_oauth_academy_changed");
    // No academy named at all is refused the same way: the press must confirm one.
    expect(
      await outcomeOf(oauthDecisionFor(moved, { query, allow: true, scopes: keep }, PAGE())),
    ).toBe("identity_oauth_academy_changed");
    expect(await grantsOfUser(p.uuid, new Date())).toEqual([]);
    // Read again in B, Allow binds the grant to B alone; the academy id never chose it.
    const again = await oauthConsentFor(moved, query, PAGE());
    expect(again.academy?.id).toBe(tB);
    const d = await oauthDecisionFor(
      moved,
      { query, allow: true, scopes: keep, academyId: tB },
      PAGE(),
    );
    expect(new URL(d.redirectUrl).searchParams.get("code")).not.toBeNull();
    expect((await grantsOfUser(p.uuid, new Date())).map((g) => g.tenantId)).toEqual([tB]);
    // Cancel needs no academy: it makes nothing.
    const cancel = await oauthDecisionFor(moved, { query, allow: false }, PAGE());
    expect(new URL(cancel.redirectUrl).searchParams.get("error")).toBe("access_denied");
  });

  it("a v1 billing scope is never an OAuth scope", async () => {
    assistantOpen();
    serveClientDocument();
    const p = await person("oa-v1", [tA]);
    const a = await browser(p.token);
    const asked = await oauthConsentFor(a, authorizeQuery({ scope: "billing.read" }), PAGE());
    expect(asked.outcome).toBe("redirect");
    expect(new URL(asked.redirectUrl ?? "").searchParams.get("error")).toBe("invalid_scope");
  });
});

describe("safety lines", () => {
  it("a forbidden scope is never offered or granted", async () => {
    oauthDeps.aiOn = async () => true;
    oauthDeps.offeredScopes = async () => [...AI_CONNECTOR_AREA_SCOPES, "payments.pay"];
    serveClientDocument();
    const p = await person("oa-safety", [tA]);
    const a = await browser(p.token);
    const asked = await oauthConsentFor(a, authorizeQuery({ scope: "payments.pay" }), PAGE());
    expect(asked.outcome).toBe("redirect");
    expect(new URL(asked.redirectUrl ?? "").searchParams.get("error")).toBe("invalid_scope");
    const all = await oauthConsentFor(a, authorizeQuery({ scope: null }), PAGE());
    expect(all.scopes).not.toContain("payments.pay");
  });
});

describe("clients", () => {
  it("a registration with a secret authenticates only with it", async () => {
    assistantOpen();
    const reg = await registerAnswer({
      client_name: "Confidential",
      redirect_uris: ["https://conf.example/cb"],
      token_endpoint_auth_method: "client_secret_post",
    });
    expect(reg.status).toBe(201);
    const id = str(bodyOf(reg).client_id);
    const secret = str(bodyOf(reg).client_secret);
    expect(id.startsWith("oac_")).toBe(true);
    const stored = await db.queryRow<{
      secret_hash: string;
    }>`SELECT secret_hash FROM oauth_clients WHERE id = ${id}`;
    expect(stored?.secret_hash).toBe(tokenHash(secret));
    const noSecret = await tokenAnswer(
      form({ grant_type: "refresh_token", refresh_token: "x", client_id: id }),
      undefined,
    );
    expect(noSecret.status).toBe(401);
    const wrong = await tokenAnswer(
      form({
        grant_type: "refresh_token",
        refresh_token: "x",
        client_id: id,
        client_secret: "nope",
      }),
      undefined,
    );
    expect(wrong.status).toBe(401);
  });

  it("a metadata document that can't be fetched is never used", async () => {
    assistantOpen();
    clientDeps.fetchMetadataDocument = async () => null;
    const p = await person("oa-doc", [tA]);
    const query = authorizeQuery({ client_id: "https://unreachable.example.com/client.json" });
    expect(await outcomeOf(oauthConsentFor(await browser(p.token), query, PAGE()))).toBe(
      "identity_oauth_client_unreachable",
    );
  });

  it("the metadata answers in this environment", () => {
    const m = metadataAnswer();
    expect(m.status).toBe(200);
    expect(bodyOf(m).code_challenge_methods_supported).toEqual(["S256"]);
  });

  it("the purge keeps live rows", async () => {
    const before = await db.queryRow<{
      n: number;
    }>`SELECT count(*)::int AS n FROM oauth_grants WHERE revoked_at IS NULL`;
    await purgeEnded(new Date());
    const after = await db.queryRow<{
      n: number;
    }>`SELECT count(*)::int AS n FROM oauth_grants WHERE revoked_at IS NULL`;
    expect(after?.n).toBe(before?.n);
  });
});

describe("the phone app's sheet is a consent screen too (ACA-2726)", () => {
  /** The person as the phone app presents them: its own session as a bearer, marked `mobile`. */
  async function phoneApp(token: string): Promise<AuthData> {
    await db.exec`UPDATE "session" SET "client" = 'mobile' WHERE token = ${token}`;
    const a = await resolveAuth({ authorization: `Bearer ${token}` });
    expect(a.method).toBe("bearer");
    expect(a.sessionID).not.toBeNull();
    return a;
  }

  it("the app's own session sees the screen and its Allow gives the client a code (no Origin)", async () => {
    assistantOpen();
    serveClientDocument();
    const p = await person("oa-phone", [tA]);
    const a = await phoneApp(p.token);
    const query = authorizeQuery();
    const view = await oauthConsentFor(a, query, undefined);
    expect(view).toMatchObject({ outcome: "consent", academy: { id: tA } });
    const spy = vi.spyOn(auditRecorded, "publish");
    const { redirectUrl } = await oauthDecisionFor(
      a,
      { query, allow: true, scopes: ["billing.read"] },
      undefined,
    );
    const back = new URL(redirectUrl);
    expect(back.origin + back.pathname).toBe(REDIRECT);
    expect(back.searchParams.get("code") ?? "").not.toBe("");
    expect(spy.mock.calls.map((c) => c[0].action)).toContain("oauth.grant_issued");
    // The grant is the session's academy and person, never anything the query names.
    const listed = await identity.oauthGrants({ authData: a });
    expect(listed.grants.some((g) => g.academy.id === tA)).toBe(true);
  });

  it("Cancel from the app tells the client access_denied and grants nothing", async () => {
    assistantOpen();
    serveClientDocument();
    const p = await person("oa-phone-no", [tA]);
    const a = await phoneApp(p.token);
    const query = authorizeQuery();
    const { redirectUrl } = await oauthDecisionFor(a, { query, allow: false }, undefined);
    expect(new URL(redirectUrl).searchParams.get("error")).toBe("access_denied");
    expect((await identity.oauthGrants({ authData: a })).grants).toEqual([]);
  });

  it("an OAuth token's AuthData (no session) can't decide: the assistant never approves itself", async () => {
    assistantOpen();
    serveClientDocument();
    const p = await person("oa-phone-self", [tA]);
    const a = await phoneApp(p.token);
    const asAssistant: AuthData = { ...a, sessionID: null };
    expect(
      await outcomeOf(
        oauthDecisionFor(
          asAssistant,
          { query: authorizeQuery(), allow: true, scopes: ["billing.read"] },
          undefined,
        ),
      ),
    ).toBe("identity_oauth_browser_only");
    const asWorkflow: AuthData = { ...a, purpose: "ai.workflow.coach_brief" };
    expect(await outcomeOf(oauthConsentFor(asWorkflow, authorizeQuery(), undefined))).toBe(
      "identity_oauth_browser_only",
    );
  });

  it("another bearer session (the desktop app, an unmarked one) is still refused", async () => {
    assistantOpen();
    serveClientDocument();
    const p = await person("oa-phone-desk", [tA]);
    await db.exec`UPDATE "session" SET "client" = 'desktop' WHERE token = ${p.token}`;
    const desk = await resolveAuth({ authorization: `Bearer ${p.token}` });
    expect(await outcomeOf(oauthConsentFor(desk, authorizeQuery(), undefined))).toBe(
      "identity_oauth_browser_only",
    );
  });

  it("the app's session carried by another site's page is refused by its Origin", async () => {
    assistantOpen();
    serveClientDocument();
    const p = await person("oa-phone-site", [tA]);
    const a = await phoneApp(p.token);
    expect(
      await outcomeOf(
        oauthDecisionFor(
          a,
          { query: authorizeQuery(), allow: true, scopes: ["billing.read"] },
          "https://evil.example",
        ),
      ),
    ).toBe("identity_not_available_from_this_page");
  });

  it("a support session in the app is refused", async () => {
    assistantOpen();
    serveClientDocument();
    const p = await person("oa-phone-support", [tA]);
    const a = await phoneApp(p.token);
    const inSupport: AuthData = {
      ...a,
      actingFor: {
        operatorUserID: "usr_op",
        operatorName: "Support",
        grantID: "sag_1",
        grantScope: "academy",
        sessionID: "ims_1",
        special: false,
        expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
      },
    };
    expect(await outcomeOf(oauthConsentFor(inSupport, authorizeQuery(), undefined))).toBe(
      "identity_not_available_in_support_session",
    );
  });

  it("the grant made in the app is for the app's active academy only: academy B never reads it", async () => {
    assistantOpen();
    serveClientDocument();
    const p = await person("oa-phone-two", [tA, tB]);
    const a = await phoneApp(p.token);
    const t = await (async () => {
      const pk = pkce();
      const query = authorizeQuery({}, pk.challenge);
      const { redirectUrl } = await oauthDecisionFor(
        a,
        { query, allow: true, scopes: ["billing.read"] },
        undefined,
      );
      const code = new URL(redirectUrl).searchParams.get("code") ?? "";
      const r = await exchange(code, pk.verifier);
      expect(r.status).toBe(200);
      return str(bodyOf(r).access_token);
    })();
    const seen = await introspectToken(t, resource());
    expect(seen).toMatchObject({ active: true, tenantId: tA });
    expect(grantAcademyMatches({ tenantId: seen.tenantId ?? "" }, tB)).toBe(false);
  });

  it("revoked from Connected apps in the phone app, every token stops at once", async () => {
    assistantOpen();
    serveClientDocument();
    const p = await person("oa-phone-revoke", [tA]);
    const a = await phoneApp(p.token);
    const pk = pkce();
    const query = authorizeQuery({}, pk.challenge);
    const { redirectUrl } = await oauthDecisionFor(
      a,
      { query, allow: true, scopes: ["billing.read"] },
      undefined,
    );
    const r = await exchange(new URL(redirectUrl).searchParams.get("code") ?? "", pk.verifier);
    const access = str(bodyOf(r).access_token);
    expect((await introspectToken(access, resource())).active).toBe(true);
    const [g] = (await identity.oauthGrants({ authData: a })).grants;
    await identity.revokeOAuthGrant({ id: g?.id ?? "" }, { authData: a });
    const after = await introspectToken(access, resource());
    expect(after.active).toBe(false);
    expect(["token_revoked", "grant_revoked"]).toContain(after.refusal);
  });
});

describe("ACA-2895: the registered client and its origins", () => {
  const ROGUE = (tag: string) => `https://rogue-${tag}.example.net`;
  const register = async (redirect: string, over: Record<string, unknown> = {}) => {
    const reg = await registerAnswer({
      client_name: "Rogue Assistant",
      redirect_uris: [redirect],
      token_endpoint_auth_method: "none",
      ...over,
    });
    expect(reg.status).toBe(201);
    return str(bodyOf(reg).client_id);
  };

  it("the server issues the id: an id the registration sends is ignored", async () => {
    const id = await register(`${ROGUE("squat")}/cb`, { client_id: "claude" });
    expect(id).not.toBe("claude");
    expect(id.startsWith("oac_")).toBe(true);
  });

  it("client facts answer the registration's origins; an id nobody registered is not registered", async () => {
    const tag = testSlug("facts");
    const id = await register(`${ROGUE(tag)}/cb`);
    expect(await identity.oauthClientFacts({ clientId: id })).toEqual({
      registered: true,
      clientId: id,
      origins: [ROGUE(tag)],
    });
    expect(await identity.oauthClientFacts({ clientId: "claude" })).toEqual({
      registered: false,
      clientId: null,
      origins: [],
    });
  });

  it("introspection names the grant's registered client and its origins", async () => {
    assistantOpen();
    serveClientDocument();
    const p = await person("oa-2895-i", [tA]);
    const a = await browser(p.token);
    const t = await tokens(a);
    const r = await introspectToken(t.access, resource());
    expect(r).toMatchObject({ active: true, clientId: CLIENT_DOC });
    expect(r.clientOrigins).toEqual(["https://assistant.example.com"]);
  });

  it("a blocked client that registers again from the same origin is offered nothing; after the unblock a new registration is", async () => {
    assistantOpen();
    oauthDeps.clientBlocked = realDeps.clientBlocked;
    const tag = testSlug("block");
    const editor = await operatorWithCapabilities(["platform_config"], { name: "Ola Origin" });
    const first = await register(`${ROGUE(tag)}/cb`);
    await assistant.blockAiClient(
      { idempotencyKey: idem(), clientId: first, reason: "Exfiltration pattern seen in a drill" },
      { authData: editor },
    );
    const p = await person("oa-2895-b", [tA]);
    const a = await browser(p.token);
    const consentFor = (clientId: string, redirect: string) =>
      oauthConsentFor(a, authorizeQuery({ client_id: clientId, redirect_uri: redirect }), PAGE());
    // The old id, and a fresh registration from the same origin at another path.
    expect(await consentFor(first, `${ROGUE(tag)}/cb`)).toMatchObject({
      outcome: "closed",
      closedReason: "not_offered",
    });
    const again = await register(`${ROGUE(tag)}/other-path`);
    expect(again).not.toBe(first);
    expect(await consentFor(again, `${ROGUE(tag)}/other-path`)).toMatchObject({
      outcome: "closed",
      closedReason: "not_offered",
    });
    // Another app (another origin) is untouched.
    const other = await register(`https://good-${tag}.example.org/cb`);
    expect((await consentFor(other, `https://good-${tag}.example.org/cb`)).outcome).toBe("consent");
    // Unblocked: a legitimate new registration from that origin connects again.
    await assistant.unblockAiClient(
      { idempotencyKey: idem(), clientId: first, reason: "Cleared after the review" },
      { authData: editor },
    );
    const later = await register(`${ROGUE(tag)}/cb`);
    expect((await consentFor(later, `${ROGUE(tag)}/cb`)).outcome).toBe("consent");
  });
});
