import { createHash, randomBytes } from "node:crypto";

import { defaultSignInPolicy, type SignInPolicy } from "@academorix/domain";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { config, identity, tenancy } from "~encore/clients";

import type { AuthData } from "../../../../../../../platform/service-kit/auth-data";
import type { GrantChangedV1 } from "../../../../../../../platform/iam/src/modules/grants/events/events.event";
import { envConfig } from "../../../../../../../platform/service-kit/env-config";
import {
  authAs,
  idem,
  outcomeOf,
  testSlug,
} from "../../../../../../../platform/service-kit/testing";
import { resolveAuth } from "../../services/auth.service";
import { getAuth } from "../../services/better-auth.service";
import { db } from "../../../../database/database";
import { oauthConsentFor, oauthDecisionFor } from "../../actions/oauth/authorize";
import { clientDeps } from "../../actions/oauth/clients";
import { oauthResources } from "../../actions/oauth/config";
import { introspectToken, writeStepUpFor } from "../../actions/oauth/grants";
import { lifecycleDeps, onDirectoryDisabled, onRoleRevoked } from "../../actions/oauth/lifecycle";
import type { OAuthSsoConnection } from "../../actions/oauth/realm-rules";
import { realmDeps, ssoStartUrl } from "../../actions/oauth/realms";
import { oauthDeps } from "../../actions/oauth/standing";
import { getGrant } from "../../actions/oauth/store";
import { tokenAnswer } from "../../actions/oauth/token";

/*
 * SSO-aware connections and step-up end to end (ACA-2715, risk HIGH). Encore test, written to run
 * with the identity suite. Threat model: realm-rules.ts (T1 to T7), apps/academorix/docs/src/internal/security/
 * threat-model-ai-surface.md (CD, SA).
 *
 * Covered: an academy and an organization with single sign-on send the consent through their
 * provider and refuse Allow until the session is a single sign-on one; UAE PASS and passkey
 * sessions connect; a write scope (and a realm's second factor) needs a fresh step-up, a stale one
 * is refused (replay); the session policy caps the grant and the tokens and stops an idle or old
 * grant on use; a stricter policy later stops grants already given; the policy unreadable is a
 * refusal; a leaver (iam) and a SCIM disable lose every grant at once, a redelivery changes
 * nothing; the write press needs a fresh factor where the policy marks writes; tenant isolation of
 * every one of these.
 */

const password = randomBytes(18).toString("base64url");
const CHROME =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36";
const CLIENT_DOC = "https://assistant.example.com/oauth/client.json";
const REDIRECT = "https://assistant.example.com/oauth/callback";
const PAGE = () => new URL(envConfig().authUrl).origin;
const resource = () => oauthResources(envConfig())[0] ?? "";

const operator: AuthData = {
  ...authAs({ tenantID: null, name: "Platform Operator", operator: true }),
  secondFactor: "totp",
};

const CONN: OAuthSsoConnection = {
  id: "ssoConnection_test",
  label: "Microsoft Entra ID",
  protocol: "oidc",
  domains: ["northside.example"],
};

const realDeps = { ...oauthDeps };
const realRealmDeps = { ...realmDeps };
const realClientDeps = { ...clientDeps };
const realLifecycle = { ...lifecycleDeps };
afterEach(() => {
  Object.assign(oauthDeps, realDeps);
  Object.assign(realmDeps, realRealmDeps);
  Object.assign(clientDeps, realClientDeps);
  Object.assign(lifecycleDeps, realLifecycle);
  vi.restoreAllMocks();
});

function open() {
  oauthDeps.aiOn = async () => true;
  oauthDeps.offeredScopes = async () => ["family.read", "family.book"];
  oauthDeps.scopesInEffect = async () => ["family.read", "family.book"];
  clientDeps.fetchMetadataDocument = async (url: string) =>
    url === CLIENT_DOC
      ? { client_id: CLIENT_DOC, client_name: "Example Assistant", redirect_uris: [REDIRECT] }
      : null;
}

/** The academy `tenantId` follows `policy` (opted in), with single sign-on when `conn` is given. */
function academyPolicy(tenantId: string, policy: SignInPolicy, conn: OAuthSsoConnection | null) {
  const realPolicy = realRealmDeps.academyPolicy;
  const realConn = realRealmDeps.connection;
  realmDeps.academyPolicy = async (id) => (id === tenantId ? policy : realPolicy(id));
  realmDeps.connection = async (kind, id) =>
    kind === "academy" && id === tenantId ? conn : realConn(kind, id);
}

const ssoOnly = (): SignInPolicy => ({
  ...defaultSignInPolicy("academy"),
  methods: { allowed: ["sso", "passkey", "password"], required: ["sso"] },
});

const pkce = () => {
  const verifier = randomBytes(32).toString("base64url");
  return { verifier, challenge: createHash("sha256").update(verifier).digest("base64url") };
};

function authorizeQuery(challenge = pkce().challenge, scope = "family.read family.book") {
  return `?${new URLSearchParams({
    response_type: "code",
    client_id: CLIENT_DOC,
    redirect_uri: REDIRECT,
    code_challenge: challenge,
    code_challenge_method: "S256",
    state: randomBytes(8).toString("hex"),
    scope,
    resource: resource(),
  }).toString()}`;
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
    accountName: "SSO group",
    slug: testSlug(tag),
    name: `SSO Academy ${tag}`,
  });
  await config.setFlagOverride(
    {
      idempotencyKey: idem(),
      layer: "tenant",
      tenantId,
      key: "ai.oauth",
      value: true,
      reason: "test",
    },
    { authData: operator },
  );
  return tenantId;
}

async function person(tag: string, tenantIds: string[], domain = "example.test") {
  const email = `${testSlug(tag)}@${domain}`;
  const user = await identity.createUser({
    email,
    name: "Sam Single",
    password,
    givenName: "Sam",
    familyName: "Single",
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
  return { token, userId: user.userId, email };
}

async function browser(token: string): Promise<AuthData> {
  const r = await getAuth().api.updateUser({
    headers: new Headers({ authorization: `Bearer ${token}` }),
    body: { name: "Sam Single" },
    returnHeaders: true,
  });
  for (const c of r.headers.getSetCookie()) {
    const pair = (c.split(";")[0] ?? "").trim();
    if (pair.slice(0, pair.indexOf("=")).endsWith("session_token"))
      return resolveAuth({ cookie: pair });
  }
  throw new Error("the session cookie was not set");
}

/** Make the browser session look as it would after another way in (a row the sign-in writes). */
async function sessionMade(
  a: AuthData,
  facts: {
    method?: string;
    secondFactor?: string | null;
    factorMinutesAgo?: number | null;
    providerMfa?: boolean;
    createdMinutesAgo?: number;
  },
) {
  const factorAt =
    facts.factorMinutesAgo === undefined || facts.factorMinutesAgo === null
      ? null
      : new Date(Date.now() - facts.factorMinutesAgo * 60_000);
  const created = new Date(Date.now() - (facts.createdMinutesAgo ?? 1) * 60_000);
  await db.exec`
    UPDATE "session" SET "signInMethod" = ${facts.method ?? "password"},
      "secondFactor" = ${facts.secondFactor ?? null}, "secondFactorAt" = ${factorAt},
      "providerMfa" = ${facts.providerMfa === true}, "createdAt" = ${created}
    WHERE id = ${a.sessionID ?? ""}`;
}

/** Allow with these scopes; the code exchanged for tokens. */
async function connect(a: AuthData, tenantId: string, scopes: string[]) {
  const p = pkce();
  const query = authorizeQuery(p.challenge);
  const { redirectUrl } = await oauthDecisionFor(
    a,
    { query, allow: true, scopes, academyId: tenantId },
    PAGE(),
  );
  const code = new URL(redirectUrl).searchParams.get("code") ?? "";
  const r = await tokenAnswer(
    new URLSearchParams({
      grant_type: "authorization_code",
      code,
      redirect_uri: REDIRECT,
      client_id: CLIENT_DOC,
      code_verifier: p.verifier,
    }).toString(),
    undefined,
  );
  const body = new Map(Object.entries(typeof r.body === "object" && r.body ? r.body : {}));
  const access = body.get("access_token");
  const refresh = body.get("refresh_token");
  const expiresIn = body.get("expires_in");
  return {
    status: r.status,
    access: typeof access === "string" ? access : "",
    refresh: typeof refresh === "string" ? refresh : "",
    expiresIn: typeof expiresIn === "number" ? expiresIn : 0,
  };
}

const grantOf = async (access: string) =>
  getGrant((await introspectToken(access, resource())).grantId ?? "");

let tA = "";
let tB = "";

beforeAll(async () => {
  tA = await academy("sso-a");
  tB = await academy("sso-b");
});

describe("T1: the consent goes through the realm's identity provider", () => {
  it("an academy that requires single sign-on answers sign_in with its provider and refuses Allow", async () => {
    open();
    academyPolicy(tA, ssoOnly(), CONN);
    const p = await person("sso-acad", [tA]);
    const a = await browser(p.token);
    const view = await oauthConsentFor(a, authorizeQuery(), PAGE());
    expect(view).toMatchObject({
      outcome: "sign_in",
      signIn: {
        reason: "sso",
        sso: { label: "Microsoft Entra ID", protocol: "oidc", startUrl: ssoStartUrl(CONN) },
      },
      scopes: [],
    });
    const start = new URL(view.signIn?.sso?.startUrl ?? "");
    expect(start.pathname).toBe("/public/sso/start");
    expect(start.searchParams.get("connection")).toBe(CONN.id);
    expect(start.searchParams.get("return")).toBe(new URL(envConfig().authUrl).host);
    expect(
      await outcomeOf(
        oauthDecisionFor(
          a,
          { query: authorizeQuery(), allow: true, scopes: ["family.read"], academyId: tA },
          PAGE(),
        ),
      ),
    ).toBe("identity_oauth_sign_in_required");
    const made = await db.queryRow<{ n: number }>`
      SELECT count(*)::int AS n FROM oauth_grants g JOIN "user" u ON u.id = g.user_id
      WHERE u.email = ${p.email}`;
    expect(made?.n).toBe(0);
    // Signed in through the provider: the screen opens and the grant records the way.
    await sessionMade(a, { method: "sso" });
    expect((await oauthConsentFor(a, authorizeQuery(), PAGE())).outcome).toBe("consent");
    const t = await connect(a, tA, ["family.read"]);
    expect(t.status).toBe(200);
    expect((await grantOf(t.access))?.signedInWith).toBe("sso");
  });

  it("an organization with enterprise single sign-on sends its verified domain through it", async () => {
    open();
    realmDeps.accountOf = async () => "acc_northside";
    realmDeps.organizationRole = async () => null;
    realmDeps.organizationPolicy = async () => ({
      ...defaultSignInPolicy("organization"),
      sso: { required: true, jit: true },
    });
    realmDeps.connection = async (kind) => (kind === "organization" ? CONN : null);
    const onDomain = await person("sso-org", [tA], "northside.example");
    const view = await oauthConsentFor(await browser(onDomain.token), authorizeQuery(), PAGE());
    expect(view).toMatchObject({ outcome: "sign_in", signIn: { reason: "sso" } });
    // Someone else in the same academy (not a member, another domain) is not governed by it.
    const other = await person("sso-org-other", [tA]);
    const theirs = await oauthConsentFor(await browser(other.token), authorizeQuery(), PAGE());
    expect(theirs.outcome).toBe("consent");
  });

  it("an organization member is governed whatever their address's domain", async () => {
    open();
    realmDeps.accountOf = async () => "acc_northside";
    realmDeps.organizationRole = async () => "admin";
    realmDeps.organizationPolicy = async () => ({
      ...defaultSignInPolicy("organization"),
      methods: { allowed: ["sso", "passkey"], required: ["sso"] },
    });
    realmDeps.connection = async (kind) => (kind === "organization" ? CONN : null);
    const p = await person("sso-org-member", [tA]);
    const view = await oauthConsentFor(await browser(p.token), authorizeQuery(), PAGE());
    expect(view).toMatchObject({ outcome: "sign_in", signIn: { reason: "sso" } });
  });

  it("the policy can't be read: refused, never open", async () => {
    open();
    realmDeps.accountOf = async () => "acc_northside";
    realmDeps.organizationRole = async () => "viewer";
    realmDeps.connection = async (kind) => (kind === "organization" ? CONN : null);
    realmDeps.organizationPolicy = async () => {
      throw new Error("realm_policy_unavailable");
    };
    const p = await person("sso-unreadable", [tA]);
    expect(await outcomeOf(oauthConsentFor(await browser(p.token), authorizeQuery(), PAGE()))).toBe(
      "identity_oauth_policy_unavailable",
    );
  });

  it("the academy's own policy can't be read: the consent and every live token are refused", async () => {
    open();
    const p = await person("sso-unreadable-academy", [tA]);
    const a = await browser(p.token);
    const t = await connect(a, tA, ["family.read"]);
    realmDeps.academyPolicy = async () => {
      throw new Error("academy_sign_in_policy_unavailable");
    };
    expect(await outcomeOf(oauthConsentFor(a, authorizeQuery(), PAGE()))).toBe(
      "identity_oauth_policy_unavailable",
    );
    expect((await introspectToken(t.access, resource())).refusal).toBe("policy_unavailable");
  });

  it("a single sign-on required later stops a grant made with a password", async () => {
    open();
    const p = await person("sso-later", [tA]);
    const a = await browser(p.token);
    const t = await connect(a, tA, ["family.read"]);
    expect((await introspectToken(t.access, resource())).active).toBe(true);
    academyPolicy(tA, ssoOnly(), CONN);
    expect((await introspectToken(t.access, resource())).refusal).toBe("sign_in_method");
    const r = await tokenAnswer(
      new URLSearchParams({
        grant_type: "refresh_token",
        refresh_token: t.refresh,
        client_id: CLIENT_DOC,
      }).toString(),
      undefined,
    );
    expect(r.status).toBe(400);
  });
});

describe("T1 and T2: UAE PASS and passkeys", () => {
  it("a UAE PASS session connects, write scope included, on its own sign-in", async () => {
    open();
    academyPolicy(
      tA,
      {
        ...defaultSignInPolicy("academy"),
        methods: { allowed: ["uae_pass", "passkey"], required: null },
      },
      null,
    );
    const p = await person("sso-uae", [tA]);
    const a = await browser(p.token);
    await sessionMade(a, { method: "uae_pass", createdMinutesAgo: 2 });
    const view = await oauthConsentFor(a, authorizeQuery(), PAGE());
    expect(view).toMatchObject({ outcome: "consent", stepUp: { needed: "never" } });
    const t = await connect(a, tA, ["family.read", "family.book"]);
    expect(t.status).toBe(200);
    expect(await grantOf(t.access)).toMatchObject({ signedInWith: "uae_pass" });
  });

  it("a passkey sign-in connects with a write scope; a password one in the same realm is refused", async () => {
    open();
    academyPolicy(
      tA,
      {
        ...defaultSignInPolicy("academy"),
        methods: { allowed: ["uae_pass", "passkey"], required: null },
      },
      null,
    );
    const p = await person("sso-passkey", [tA]);
    const a = await browser(p.token);
    expect((await oauthConsentFor(a, authorizeQuery(), PAGE())).outcome).toBe("sign_in");
    await sessionMade(a, { method: "passkey", secondFactor: "passkey", factorMinutesAgo: 1 });
    const t = await connect(a, tA, ["family.book"]);
    expect(t.status).toBe(200);
    expect((await grantOf(t.access))?.stepUpAt).not.toBeNull();
  });
});

describe("T2 and T5: step-up before a grant that can act", () => {
  it("a write scope without a fresh factor is refused; read-only is not; after a step-up it is", async () => {
    open();
    const p = await person("sso-stepup", [tA]);
    const a = await browser(p.token);
    const view = await oauthConsentFor(a, authorizeQuery(), PAGE());
    expect(view).toMatchObject({
      outcome: "consent",
      writeScopes: ["family.book"],
      stepUp: { needed: "writes", strong: false, minutes: 10 },
    });
    expect(
      await outcomeOf(
        oauthDecisionFor(
          a,
          {
            query: authorizeQuery(),
            allow: true,
            scopes: ["family.read", "family.book"],
            academyId: tA,
          },
          PAGE(),
        ),
      ),
    ).toBe("identity_oauth_step_up_required");
    expect((await connect(a, tA, ["family.read"])).status).toBe(200);
    await sessionMade(a, { secondFactor: "email_code", factorMinutesAgo: 1 });
    expect((await connect(a, tA, ["family.book"])).status).toBe(200);
  });

  it("a step-up older than the window is refused (a replayed decision can't ride on it)", async () => {
    open();
    const p = await person("sso-stale", [tA]);
    const a = await browser(p.token);
    await sessionMade(a, { secondFactor: "totp", factorMinutesAgo: 11 });
    const query = authorizeQuery();
    expect(
      await outcomeOf(
        oauthDecisionFor(a, { query, allow: true, scopes: ["family.book"], academyId: tA }, PAGE()),
      ),
    ).toBe("identity_oauth_step_up_required");
    // A client can't supply the proof: the request has no field that counts.
    const forged = `${query}&step_up=1&second_factor_at=${encodeURIComponent(new Date().toISOString())}`;
    expect(
      await outcomeOf(
        oauthDecisionFor(
          a,
          { query: forged, allow: true, scopes: ["family.book"], academyId: tA },
          PAGE(),
        ),
      ),
    ).not.toBe("ok");
  });

  it("where the academy requires a second factor, every grant needs a strong step-up; a mailed code doesn't do", async () => {
    open();
    academyPolicy(tA, { ...defaultSignInPolicy("academy"), secondFactor: "everyone" }, null);
    const p = await person("sso-strong", [tA]);
    const a = await browser(p.token);
    await sessionMade(a, { secondFactor: "email_code", factorMinutesAgo: 1 });
    const view = await oauthConsentFor(a, authorizeQuery(), PAGE());
    expect(view).toMatchObject({ outcome: "consent", stepUp: { needed: "always", strong: true } });
    expect(
      await outcomeOf(
        oauthDecisionFor(
          a,
          { query: authorizeQuery(), allow: true, scopes: ["family.read"], academyId: tA },
          PAGE(),
        ),
      ),
    ).toBe("identity_oauth_step_up_required");
    await sessionMade(a, { secondFactor: "totp", factorMinutesAgo: 1 });
    const t = await connect(a, tA, ["family.read"]);
    expect(t.status).toBe(200);
  });

  it("a second factor required later stops a grant whose consent proved none", async () => {
    open();
    const p = await person("sso-factor-later", [tA]);
    const t = await connect(await browser(p.token), tA, ["family.read"]);
    academyPolicy(tA, { ...defaultSignInPolicy("academy"), secondFactor: "everyone" }, null);
    expect((await introspectToken(t.access, resource())).refusal).toBe("factor_required");
  });
});

describe("T3: the academy's session policy caps the token lifetime", () => {
  const short = (): SignInPolicy => ({
    ...defaultSignInPolicy("academy"),
    session: { idleMinutes: 5, absoluteHours: 12 },
  });

  it("the grant lasts the academy's lifetime, the access token at most its idle timeout", async () => {
    open();
    academyPolicy(tA, short(), null);
    const p = await person("sso-life", [tA]);
    const a = await browser(p.token);
    const view = await oauthConsentFor(a, authorizeQuery(), PAGE());
    expect(view).toMatchObject({ outcome: "consent", expiresInHours: 12, expiresInDays: 1 });
    const t = await connect(a, tA, ["family.read"]);
    expect(t.status).toBe(200);
    expect(t.expiresIn).toBeLessThanOrEqual(5 * 60);
    const g = await grantOf(t.access);
    expect(g ? g.expiresAt.getTime() - g.createdAt.getTime() : 0).toBeLessThanOrEqual(
      12 * 3_600_000,
    );
    const refresh = await db.queryRow<{ expires_at: Date }>`
      SELECT expires_at FROM oauth_tokens WHERE grant_id = ${g?.id ?? ""} AND kind = 'refresh'`;
    expect((refresh?.expires_at.getTime() ?? 0) - Date.now()).toBeLessThanOrEqual(5 * 60_000);
  });

  it("idle past the timeout, or past the lifetime, the grant stops on its next use", async () => {
    open();
    const p = await person("sso-idle", [tA]);
    const t = await connect(await browser(p.token), tA, ["family.read"]);
    const id = (await grantOf(t.access))?.id ?? "";
    academyPolicy(tA, short(), null);
    await db.exec`UPDATE oauth_grants SET last_used_at = now() - interval '6 minutes' WHERE id = ${id}`;
    expect((await introspectToken(t.access, resource())).refusal).toBe("session_idle");
    await db.exec`
      UPDATE oauth_grants SET last_used_at = now(), created_at = now() - interval '13 hours'
      WHERE id = ${id}`;
    expect((await introspectToken(t.access, resource())).refusal).toBe("session_ended");
  });

  it("each use moves the last use on, so an app in use never idles out", async () => {
    open();
    const p = await person("sso-touch", [tA]);
    const t = await connect(await browser(p.token), tA, ["family.read"]);
    const id = (await grantOf(t.access))?.id ?? "";
    await db.exec`UPDATE oauth_grants SET last_used_at = now() - interval '2 minutes' WHERE id = ${id}`;
    await introspectToken(t.access, resource());
    const row = await db.queryRow<{
      last: Date;
    }>`SELECT last_used_at AS last FROM oauth_grants WHERE id = ${id}`;
    expect(Date.now() - (row?.last.getTime() ?? 0)).toBeLessThan(60_000);
  });
});

describe("T4: a leaver loses every grant at once", () => {
  it("the last role in an academy taken away revokes that academy's grants, never another's", async () => {
    open();
    const p = await person("sso-leaver", [tA, tB]);
    const a = await browser(p.token);
    const inA = await connect(a, tA, ["family.read"]);
    await identity.switchTenant({ idempotencyKey: idem(), tenantId: tB }, { authData: a });
    const inB = await connect(await browser(p.token), tB, ["family.read"]);
    lifecycleDeps.stillMember = async (_u, tenantId) => tenantId !== tA;
    const msg: GrantChangedV1 = {
      version: 1,
      dedupeKey: `grant.revoked:${idem()}`,
      tenantId: tA,
      kind: "revoked",
      grantId: "gra_test",
      userId: p.userId,
      role: "family",
      permission: null,
      scopePath: "academy",
      occurredAt: new Date().toISOString(),
    };
    expect(await onRoleRevoked(msg)).toBe(1);
    expect((await introspectToken(inA.access, resource())).active).toBe(false);
    expect((await introspectToken(inB.access, resource())).active).toBe(true);
    // A redelivery revokes nothing more; a role given, or one still held, changes nothing.
    expect(await onRoleRevoked(msg)).toBe(0);
    expect(await onRoleRevoked({ ...msg, kind: "given" })).toBe(0);
    lifecycleDeps.stillMember = async () => true;
    expect(await onRoleRevoked({ ...msg, tenantId: tB })).toBe(0);
    expect((await introspectToken(inB.access, resource())).active).toBe(true);
  });

  it("the membership read failing is redelivered, never guessed", async () => {
    lifecycleDeps.stillMember = async () => {
      throw new Error("iam unavailable");
    };
    const p = await person("sso-leaver-fail", [tA]);
    await expect(
      onRoleRevoked({
        version: 1,
        dedupeKey: `grant.revoked:${idem()}`,
        tenantId: tA,
        kind: "revoked",
        grantId: "gra_test",
        userId: p.userId,
        role: "family",
        permission: null,
        scopePath: "academy",
        occurredAt: new Date().toISOString(),
      }),
    ).rejects.toThrow();
  });

  it("a SCIM disable revokes every grant in every academy, with every token", async () => {
    open();
    const p = await person("sso-scim", [tA, tB]);
    const a = await browser(p.token);
    const inA = await connect(a, tA, ["family.read"]);
    await identity.switchTenant({ idempotencyKey: idem(), tenantId: tB }, { authData: a });
    const inB = await connect(await browser(p.token), tB, ["family.read"]);
    expect(await onDirectoryDisabled(p.userId)).toBe(2);
    expect((await introspectToken(inA.access, resource())).refusal).toBe("token_revoked");
    expect((await introspectToken(inB.access, resource())).refusal).toBe("token_revoked");
    expect(await onDirectoryDisabled(p.userId)).toBe(0);
    const r = await tokenAnswer(
      new URLSearchParams({
        grant_type: "refresh_token",
        refresh_token: inA.refresh,
        client_id: CLIENT_DOC,
      }).toString(),
      undefined,
    );
    expect(r.status).toBe(400);
  });
});

describe("T2 and T5: a write the policy marks needs a fresh factor at the press", () => {
  const marked = (): SignInPolicy => ({
    ...defaultSignInPolicy("academy"),
    stepUp: { minutes: 10, forRecords: true },
  });

  it("refused without a fresh factor, allowed with one; nothing to ask where writes aren't marked", async () => {
    open();
    const p = await person("sso-press", [tA]);
    const a = await browser(p.token);
    await sessionMade(a, { secondFactor: "totp", factorMinutesAgo: 1 });
    const t = await connect(a, tA, ["family.read", "family.book"]);
    const id = (await grantOf(t.access))?.id ?? "";
    expect(await writeStepUpFor(a, id)).toMatchObject({ required: false });
    academyPolicy(tA, marked(), null);
    expect((await introspectToken(t.access, resource())).writeStepUp).toMatchObject({
      required: true,
      minutes: 10,
    });
    await sessionMade(a, { secondFactor: "totp", factorMinutesAgo: 30 });
    expect(await outcomeOf(writeStepUpFor(a, id))).toBe("step_up_required");
    await sessionMade(a, { secondFactor: "totp", factorMinutesAgo: 1 });
    expect(await writeStepUpFor(a, id)).toMatchObject({ required: true });
  });

  it("another person's grant is not_found; a support session or an API key never presses", async () => {
    open();
    const owner = await person("sso-press-owner", [tA]);
    const oa = await browser(owner.token);
    const t = await connect(oa, tA, ["family.read"]);
    const id = (await grantOf(t.access))?.id ?? "";
    const intruder = await person("sso-press-other", [tA]);
    expect(await outcomeOf(writeStepUpFor(await browser(intruder.token), id))).toBe(
      "identity_oauth_grant_not_found",
    );
    const support: AuthData = {
      ...oa,
      actingFor: {
        operatorUserID: "usr_op",
        operatorName: "Op",
        grantID: "sag_x",
        grantScope: "account",
        sessionID: "ims_x",
        special: false,
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
      },
    };
    expect(await outcomeOf(writeStepUpFor(support, id))).toBe(
      "identity_not_available_in_support_session",
    );
    expect(await outcomeOf(writeStepUpFor({ ...oa, method: "api_key" }, id))).toBe(
      "identity_oauth_press_only",
    );
  });
});

describe("T6: tenant isolation", () => {
  it("academy A's single sign-on and policy never touch the consent or grants in academy B", async () => {
    open();
    const p = await person("sso-iso", [tB, tA]);
    const a = await browser(p.token);
    const inB = await connect(a, tB, ["family.read"]);
    academyPolicy(tA, { ...ssoOnly(), session: { idleMinutes: 5, absoluteHours: 1 } }, CONN);
    expect((await oauthConsentFor(a, authorizeQuery(), PAGE())).outcome).toBe("consent");
    expect((await introspectToken(inB.access, resource())).active).toBe(true);
  });
});
