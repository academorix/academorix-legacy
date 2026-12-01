import { generateKeyPair, SignJWT, exportJWK, createLocalJWKSet } from "jose";
import { beforeAll, describe, expect, it } from "vitest";
import { identity, tenancy } from "~encore/clients";

import { fromPublicId, toPublicId } from "@academorix/db";

import { hostMap } from "#lib/host-map";
import { authAs, idem, testSlug } from "#lib/testing";
import { db } from "../../../infra/database";
import { scimForTests } from "../../identity/actions/scim.action";
import {
  beginSso,
  connectionForEmail,
  parseCertificate,
  setJwksForTests,
  setProviderFetchForTests,
  settleClaims,
  takeHandoff,
  mintHandoff,
  verifyDomain,
  verifyOidc,
  recordTest,
  authnContextsOf,
  secureClaimedAccount,
} from "../actions/sso.action";

/*
 * Sign-in by realm, step d: single sign-on per realm.
 *
 *   - OIDC end to end against a local provider (keys made here, nothing leaves the test):
 *     discovery by email, start, callback with PKCE + nonce + state once, the ID token checked
 *     (issuer, audience, signature), a just-in-time account with the mapped organization role;
 *   - the trust rules: an address off the realm's verified domains, no mapped group, a reused
 *     state, a wrong nonce, a foreign audience are all refused;
 *   - management: owners / admins only (another organization's owner gets not_found), never an
 *     owner role through a group, never a webmail domain, the client secret never returned;
 *   - a SAML certificate by fingerprint; SCIM joiners and leavers follow the group mapping.
 * The test certificate below is public material only (its key was never kept).
 */

const TEST_CERT = `-----BEGIN CERTIFICATE-----
MIIC/jCCAeagAwIBAgIUR3/k4+rcFpnFFM8NDKpDJ7bVChcwDQYJKoZIhvcNAQEL
BQAwHzEdMBsGA1UEAwwUdGVzdC1pZHAuZXhhbXBsZS5vcmcwHhcNMjYxMTE2MTA1
NjI0WhcNNDYxMTExMTA1NjI0WjAfMR0wGwYDVQQDDBR0ZXN0LWlkcC5leGFtcGxl
Lm9yZzCCASIwDQYJKoZIhvcNAQEBBQADggEPADCCAQoCggEBAIpZ0loYEQ6QvV75
Lll9SiJ8Un4ZwKjxsKy8HqADtC35aYtZWNZ/Re+3UK7q9XEQSKXdTVMwBaRuBgNV
E1p0DUhkuHCZQLjG0oPYXZqgBdD5yDkvbQ1HHyI3/oXtKEljuu/KaWwI1VLEDzvh
VLcHmzguMJEOCWjc4wSpbu5AgmXURTfkHG8qqGnW2oakTO6a08VuLO/Lnz50DJtu
lRMii1E9CsJ3INFFrvDKMT5J9aFVyPJ0EMrXjgcYVChJTtneCSmIzgsmegnXGUsv
rQXDOwAf0zbB9R/uCjaamLWNUF1US/CAxOnFXXp/d/06a1Xo5BNLEVSGLKlfyebo
dqHD8fsCAwEAAaMyMDAwHQYDVR0OBBYEFIjQ+Mu3pYDiLjJw7X5q6VKAaCuVMA8G
A1UdEwEB/wQFMAMBAf8wDQYJKoZIhvcNAQELBQADggEBAF6i1d1FQl1rNP52oZGx
qUL4AwZOty/jpzQL0tkkW6eLRuuEl7ZoqHiMZKagAnll2wPQdHh4d63l1G4+5gRn
lW1NYR8H/Bmd1JSUysK3AQCpscqufGcjCG3Mj0jWW8iBVX6k5RTupiUeBFEO0aGs
r1b9RuPcOSfUn1JAk1Ea3k/0uuKRdGobOwTa6d5UNaV87lWe7ddCG5T6P4iKaiH6
/zRpdhuYcpNCPlnEFzIiMHtujl38t4sZt7Joi5r8qECHXivGFn9u4l0RvhnUFmVV
5eT5ipvh0nnKAzjDPf2MQp0hYro0zIQtBicQTahjqxV5vcYyEIUQuCNxSw9l3pgu
ZUA=
-----END CERTIFICATE-----`;

const ISSUER = "https://idp.example.org";
/** A platform host of the test environment (auth. / app.): discovery runs there for any realm. */
const PLATFORM_HOST = hostMap().platformHosts[0]!;
const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

async function person(tag: string) {
  const email = `${testSlug(tag)}@example.test`;
  const u = await identity.createUser({
    email,
    name: `${tag} Owner`,
    password: null,
    givenName: tag,
    familyName: "Owner",
    verified: true,
  });
  return {
    userId: u.userId,
    email,
    auth: authAs({ tenantID: null, userID: u.userId, name: tag }),
  };
}

async function organization(tag: string) {
  const owner = await person(tag);
  const academy = await tenancy.createAcademy(
    {
      idempotencyKey: idem(),
      name: `Academy ${tag}`,
      sports: ["football"],
      country: "AE",
      language: "en",
      slug: testSlug(tag),
    },
    { authData: owner.auth },
  );
  const id = (await tenancy.myOrganizations({ authData: owner.auth })).organizations[0]!.id;
  return { owner, id, tenantId: academy.tenantId };
}

describe("single sign-on (OIDC, end to end)", () => {
  let A: Awaited<ReturnType<typeof organization>>;
  let B: Awaited<ReturnType<typeof organization>>;
  const domain = `${testSlug("corp")}.example.org`;
  type PrivateKey = Awaited<ReturnType<typeof generateKeyPair>>["privateKey"];
  const keys = { kid: "k1" } as { kid: string; privateKey?: PrivateKey };
  const tokens = new Map<string, Record<string, unknown>>();
  let savedView: { oidc: { clientSecretSet: boolean } | null } | null = null;
  let silentBeforeTest: unknown = "unset";
  let testPassed = false;

  /** The provider: discovery, and a token endpoint answering the claims queued for a code. */
  const fetcher = (async (url: string | URL | Request, init?: RequestInit) => {
    const u = String(url);
    if (u.endsWith("/.well-known/openid-configuration"))
      return new Response(
        JSON.stringify({
          issuer: ISSUER,
          authorization_endpoint: `${ISSUER}/authorize`,
          token_endpoint: `${ISSUER}/token`,
          jwks_uri: `${ISSUER}/jwks`,
        }),
      );
    if (u === `${ISSUER}/token`) {
      const body = new URLSearchParams(String(init?.body));
      const claims = tokens.get(body.get("code") ?? "");
      if (
        !claims ||
        body.get("client_secret") !== "test-client-secret" ||
        !body.get("code_verifier")
      )
        return new Response("{}", { status: 400 });
      const id_token = await new SignJWT(claims)
        .setProtectedHeader({ alg: "RS256", kid: keys.kid })
        .setIssuer((claims["iss"] as string) ?? ISSUER)
        .setAudience((claims["aud"] as string) ?? "client-1")
        .setIssuedAt()
        .setExpirationTime("5m")
        .sign(keys.privateKey!);
      return new Response(JSON.stringify({ id_token }));
    }
    return new Response("{}", { status: 404 });
  }) as typeof fetch;

  /** Run the browser's trip: start → provider → callback, with these claims. */
  async function signIn(
    claims: Record<string, unknown>,
    mutate?: (q: { code: string; state: string }) => void,
  ) {
    const conn = await connectionForEmail(PLATFORM_HOST, String(claims["email"] ?? `x@${domain}`));
    const to = await beginSso({
      connection: conn ? toPublicId("ssoConnection", conn.id) : "sso_none",
      return: PLATFORM_HOST,
    });
    if (!to) return { verified: null, nonce: null };
    const url = new URL(to);
    const nonce = url.searchParams.get("nonce")!;
    const c = `code-${Math.random()}`;
    tokens.set(c, { nonce, ...claims });
    const q = { code: c, state: url.searchParams.get("state")! };
    mutate?.(q);
    return { verified: await verifyOidc(q, fetcher), nonce };
  }

  beforeAll(async () => {
    const pair = await generateKeyPair("RS256");
    keys.privateKey = pair.privateKey;
    const jwk = { ...(await exportJWK(pair.publicKey)), kid: keys.kid, alg: "RS256" };
    setJwksForTests(() => createLocalJWKSet({ keys: [jwk] }) as never);
    setProviderFetchForTests(fetcher);
    A = await organization("ssa");
    B = await organization("ssb");
    const saved = await identity.saveOrganizationSso(
      {
        idempotencyKey: idem(),
        id: A.id,
        revision: 0,
        protocol: "oidc",
        label: "Microsoft Entra ID",
        oidc: { issuer: ISSUER, clientId: "client-1", clientSecret: "test-client-secret" },
        jit: true,
        groupToRole: [{ group: "Coaches", role: "viewer", reach: { academyIds: null } }],
      },
      { authData: A.owner.auth },
    );
    savedView = saved;
    await identity.organizationSsoDomain(
      { id: A.id, action: "add", domain },
      { authData: A.owner.auth },
    );
    const conn = (await db.queryRow<{
      id: string;
    }>`SELECT id FROM sso_connections WHERE realm_id = ${A.id}`)!;
    const tok = (await db.queryRow<{ t: string }>`
      SELECT verification_token AS t FROM sso_domains WHERE connection_id = ${conn.id}`)!.t;
    await verifyDomain({ kind: "organization", id: A.id }, domain, A.owner.userId, async (n) =>
      n === `_academorix-sso.${domain}` ? [`academorix-sso=${tok}`] : [],
    );
    // Not configured until a test passes: discovery stays silent.
    silentBeforeTest = await connectionForEmail(PLATFORM_HOST, `jo@${domain}`);
    const row = (await db.queryRow`SELECT * FROM sso_connections WHERE id = ${conn.id}`) as never;
    testPassed = await recordTest(
      row,
      { subject: "t", email: `t@${domain}`, name: "T", groups: ["Coaches"], mfa: false },
      null,
    );
  });

  it("keeps the client secret, and stays silent until its test passed", () => {
    expect(JSON.stringify(savedView)).not.toContain("test-client-secret");
    expect(savedView?.oidc?.clientSecretSet).toBe(true);
    expect(silentBeforeTest).toBeNull();
    expect(testPassed).toBe(true);
  });

  it("stores the attribute map, group reach and test steps as values SQL reads (ACA-2640)", async () => {
    // Bound as JSON text straight to jsonb they were stored as jsonb strings; now they are an
    // object, an object and an array, read by key in SQL.
    const conn = await db.queryRow<{
      map_kind: string;
      steps_kind: string;
      email: string | null;
      first_step: string | null;
    }>`
      SELECT jsonb_typeof(attribute_map) AS map_kind, jsonb_typeof(last_test_steps) AS steps_kind,
             attribute_map->>'email' AS email, last_test_steps->0->>'step' AS first_step
      FROM sso_connections WHERE realm_id = ${A.id}`;
    expect(conn).toEqual({
      map_kind: "object",
      steps_kind: "array",
      email: "email",
      first_step: "reachable",
    });
    const groups = await db.queryAll<{ group_name: string; kind: string; ids: string | null }>`
      SELECT g.group_name, jsonb_typeof(g.reach) AS kind, jsonb_typeof(g.reach->'academyIds') AS ids
      FROM sso_group_roles g JOIN sso_connections c ON c.id = g.connection_id
      WHERE c.realm_id = ${A.id}`;
    expect(groups).toEqual([{ group_name: "Coaches", kind: "object", ids: "null" }]);
  });

  it("signs a new person in just in time with the mapped role, once", async () => {
    const { verified } = await signIn({
      sub: "u-1",
      email: `jo@${domain}`,
      name: "Jo Coach",
      groups: ["Coaches"],
      amr: ["mfa"],
    });
    expect(verified?.claims).toMatchObject({
      email: `jo@${domain}`,
      groups: ["Coaches"],
      mfa: true,
    });
    const out = await settleClaims(verified!.conn, verified!.claims);
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect((await tenancy.organizationRoleOf({ accountId: A.id, userId: out.userId })).role).toBe(
      "viewer",
    );
    const code1 = await mintHandoff({
      userId: out.userId,
      connectionId: verified!.conn.id,
      mfa: true,
      returnHost: PLATFORM_HOST,
    });
    expect(await takeHandoff(code1)).toMatchObject({
      userId: out.userId,
      returnHost: PLATFORM_HOST,
    });
    expect(await takeHandoff(code1)).toBeNull();
    // The same subject again is the same account.
    const again = await signIn({
      sub: "u-1",
      email: `jo@${domain}`,
      name: "Jo Coach",
      groups: ["Coaches"],
    });
    const out2 = await settleClaims(again.verified!.conn, again.verified!.claims);
    expect(out2).toMatchObject({ ok: true, userId: out.userId });
  });

  it("refuses an address off the realm's domains and a person no group maps", async () => {
    const off = await signIn(
      { sub: "u-2", email: `eve@other.example.org`, groups: ["Coaches"] },
      () => undefined,
    );
    // Discovery finds no connection for that address: nothing starts.
    expect(off.verified).toBeNull();
    const conn =
      (await db.queryRow`SELECT * FROM sso_connections WHERE realm_id = ${A.id}`) as never;
    expect(
      await settleClaims(conn, {
        subject: "u-2",
        email: "eve@other.example.org",
        name: null,
        groups: ["Coaches"],
        mfa: false,
      }),
    ).toEqual({
      ok: false,
      reason: "email_not_on_domain",
    });
    expect(
      await settleClaims(conn, {
        subject: "u-3",
        email: `nogroup@${domain}`,
        name: null,
        groups: ["Finance"],
        mfa: false,
      }),
    ).toEqual({
      ok: false,
      reason: "no_role",
    });
  });

  it("refuses a reused state, a wrong nonce and a foreign audience", async () => {
    let state = "";
    const first = await signIn({ sub: "u-4", email: `al@${domain}`, groups: ["Coaches"] }, (q) => {
      state = q.state;
    });
    expect(first.verified).not.toBeNull();
    tokens.set("again", { nonce: first.nonce, sub: "u-4", email: `al@${domain}` });
    expect(await verifyOidc({ code: "again", state }, fetcher)).toBeNull();
    const wrongNonce = await signIn(
      { sub: "u-5", email: `al@${domain}`, groups: ["Coaches"] },
      (q) => {
        tokens.set(q.code, { ...tokens.get(q.code)!, nonce: "not-it" });
      },
    );
    expect(wrongNonce.verified).toBeNull();
    await expect(
      signIn({ sub: "u-6", email: `al@${domain}`, aud: "someone-else" }),
    ).rejects.toBeTruthy();
  });

  it("is managed by the organization's owners and admins only, within the rules", async () => {
    expect(await code(identity.getOrganizationSso({ id: A.id }, { authData: B.owner.auth }))).toBe(
      "not_found",
    );
    expect(
      await code(
        identity.saveOrganizationSso(
          {
            idempotencyKey: idem(),
            id: B.id,
            revision: 0,
            protocol: "oidc",
            label: "IdP",
            oidc: { issuer: ISSUER, clientId: "c", clientSecret: "s" },
            jit: true,
            groupToRole: [{ group: "Execs", role: "owner", reach: { academyIds: null } }],
          },
          { authData: B.owner.auth },
        ),
      ),
    ).toBe("invalid_argument");
    await identity.saveOrganizationSso(
      {
        idempotencyKey: idem(),
        id: B.id,
        revision: 0,
        protocol: "oidc",
        label: "IdP",
        oidc: { issuer: ISSUER, clientId: "c", clientSecret: "s" },
        jit: false,
        groupToRole: [],
      },
      { authData: B.owner.auth },
    );
    expect(
      await code(
        identity.organizationSsoDomain(
          { id: B.id, action: "add", domain: "gmail.com" },
          { authData: B.owner.auth },
        ),
      ),
    ).toBe("invalid_argument");
    // Another realm can't verify A's domain.
    await identity.organizationSsoDomain(
      { id: B.id, action: "add", domain },
      { authData: B.owner.auth },
    );
    const bConn = (await db.queryRow<{
      id: string;
    }>`SELECT id FROM sso_connections WHERE realm_id = ${B.id}`)!;
    const bTok = (await db.queryRow<{ t: string }>`
      SELECT verification_token AS t FROM sso_domains WHERE connection_id = ${bConn.id}`)!.t;
    expect(
      await code(
        verifyDomain({ kind: "organization", id: B.id }, domain, B.owner.userId, async () => [
          `academorix-sso=${bTok}`,
        ]),
      ),
    ).toBe("already_exists");
  });

  it("joins and removes people through SCIM by their groups", async () => {
    const { token } = await identity.organizationScim(
      { id: A.id, enabled: true },
      { authData: A.owner.auth },
    );
    expect(token).toMatch(/^amx_scim_/);
    const conn = await scimForTests.connectionOfToken(`Bearer ${token}`);
    expect(conn).not.toBeNull();
    expect(
      await scimForTests.connectionOfToken("Bearer amx_scim_wrongwrongwrongwrongwrong"),
    ).toBeNull();
    const user = await scimForTests.createUserFrom(conn!, {
      userName: `sam@${domain}`,
      displayName: "Sam Scim",
      externalId: "ext-1",
    });
    // No group yet: no role.
    expect(
      (await tenancy.organizationRoleOf({ accountId: A.id, userId: user.id })).role,
    ).toBeNull();
    await scimForTests.setMembers(conn!, "Coaches", [user.id], []);
    expect((await tenancy.organizationRoleOf({ accountId: A.id, userId: user.id })).role).toBe(
      "viewer",
    );
    await scimForTests.patchUser(conn!, user.id, {
      schemas: ["urn:ietf:params:scim:api:messages:2.0:PatchOp"],
      Operations: [{ op: "replace", path: "active", value: false }],
    });
    expect(
      (await tenancy.organizationRoleOf({ accountId: A.id, userId: user.id })).role,
    ).toBeNull();
    await expect(
      scimForTests.createUserFrom(conn!, { userName: "mallory@elsewhere.example.org" }),
    ).rejects.toMatchObject({ status: 400 });
  });
});

describe("who manages an organization's single sign-on (manage_sso, CTO ruling 28 Nov)", () => {
  let C: Awaited<ReturnType<typeof organization>>;
  let other: Awaited<ReturnType<typeof organization>>;
  let wideAdmin: Awaited<ReturnType<typeof person>>;
  let narrowAdmin: Awaited<ReturnType<typeof person>>;
  let viewer: Awaited<ReturnType<typeof person>>;
  const ssoDomain = `${testSlug("ssocap")}.example.org`;
  type GroupRole = { group: string; role: string; reach: { academyIds: string[] | null } };
  const connection = (
    groupToRole: GroupRole[],
  ): {
    protocol: "oidc";
    label: string;
    oidc: { issuer: string; clientId: string; clientSecret: string };
    jit: boolean;
    groupToRole: GroupRole[];
  } => ({
    protocol: "oidc",
    label: "Directory",
    oidc: { issuer: ISSUER, clientId: "client-c", clientSecret: "secret-c" },
    jit: false,
    groupToRole,
  });
  const revision = async () =>
    (await identity.getOrganizationSso({ id: C.id }, { authData: C.owner.auth })).connection
      ?.revision ?? 0;

  beforeAll(async () => {
    C = await organization("ssc");
    other = await organization("ssd");
    wideAdmin = await person("sscwide");
    narrowAdmin = await person("sscnarrow");
    viewer = await person("sscview");
    const members: {
      who: Awaited<ReturnType<typeof person>>;
      role: "admin" | "viewer";
      academyIds: string[] | null;
    }[] = [
      { who: wideAdmin, role: "admin", academyIds: null },
      { who: narrowAdmin, role: "admin", academyIds: [C.tenantId] },
      { who: viewer, role: "viewer", academyIds: null },
    ];
    for (const { who, role, academyIds } of members)
      await tenancy.addOrganizationMember(
        {
          idempotencyKey: idem(),
          id: C.id,
          email: who.email,
          name: `${role} member`,
          role,
          academyIds,
        },
        { authData: C.owner.auth },
      );
  });

  it("an admin of chosen academies or a viewer is refused every read and write", async () => {
    for (const who of [narrowAdmin, viewer]) {
      const as = { authData: who.auth };
      expect(await code(identity.getOrganizationSso({ id: C.id }, as))).toBe("permission_denied");
      expect(
        await code(
          identity.saveOrganizationSso(
            { idempotencyKey: idem(), id: C.id, revision: 0, ...connection([]) },
            as,
          ),
        ),
      ).toBe("permission_denied");
      expect(
        await code(
          identity.organizationSsoDomain({ id: C.id, action: "add", domain: ssoDomain }, as),
        ),
      ).toBe("permission_denied");
      expect(await code(identity.testOrganizationSso({ id: C.id }, as))).toBe("permission_denied");
      expect(await code(identity.organizationScim({ id: C.id, enabled: false }, as))).toBe(
        "permission_denied",
      );
      expect(await code(identity.organizationSecurityEvents({ id: C.id }, as))).toBe(
        "permission_denied",
      );
    }
    // Another organization's owner is not a member here: not_found, no existence leak.
    expect(
      await code(identity.getOrganizationSso({ id: C.id }, { authData: other.owner.auth })),
    ).toBe("not_found");
  });

  it("an admin who reaches every academy manages it, mapping no group above their own role or reach", async () => {
    const as = { authData: wideAdmin.auth };
    // A group can't give an academy outside the organization.
    expect(
      await code(
        identity.saveOrganizationSso(
          {
            idempotencyKey: idem(),
            id: C.id,
            revision: 0,
            ...connection([
              { group: "Execs", role: "admin", reach: { academyIds: [other.tenantId] } },
            ]),
          },
          as,
        ),
      ),
    ).toBe("permission_denied");
    const saved = await identity.saveOrganizationSso(
      {
        idempotencyKey: idem(),
        id: C.id,
        revision: 0,
        ...connection([
          { group: "Heads", role: "admin", reach: { academyIds: null } },
          { group: "Staff", role: "viewer", reach: { academyIds: [C.tenantId] } },
        ]),
      },
      as,
    );
    expect(saved.revision).toBe(1);
    await identity.organizationSsoDomain({ id: C.id, action: "add", domain: ssoDomain }, as);
    expect((await identity.testOrganizationSso({ id: C.id }, as)).startUrl).toContain("test=");
    expect(
      (await identity.organizationSecurityEvents({ id: C.id }, as)).events.length,
    ).toBeGreaterThan(0);
    // A domain change is audited with who made it.
    const added = await db.queryRow<{ actor_id: string | null }>`
      SELECT actor_id FROM security_events
      WHERE realm_id = ${C.id} AND action = 'sso.domain.added' ORDER BY at DESC LIMIT 1`;
    expect(added?.actor_id).toBe(wideAdmin.userId);
    await identity.organizationSsoDomain({ id: C.id, action: "remove", domain: ssoDomain }, as);
    const removed = await db.queryRow<{ actor_id: string | null }>`
      SELECT actor_id FROM security_events
      WHERE realm_id = ${C.id} AND action = 'sso.domain.removed' ORDER BY at DESC LIMIT 1`;
    expect(removed?.actor_id).toBe(wideAdmin.userId);
    expect(await revision()).toBe(1);
  });

  it("only an owner turns on directory sync and mints its token", async () => {
    expect(
      await code(
        identity.organizationScim({ id: C.id, enabled: true }, { authData: wideAdmin.auth }),
      ),
    ).toBe("permission_denied");
    const on = await identity.organizationScim(
      { id: C.id, enabled: true },
      { authData: C.owner.auth },
    );
    expect(on.token).toMatch(/^amx_scim_/);
    // Switching it off is single sign-on management: the all-academy admin may.
    expect(
      await identity.organizationScim({ id: C.id, enabled: false }, { authData: wideAdmin.auth }),
    ).toEqual({ enabled: false, token: null });
  });

  it("refuses an owner the organization's single sign-on rule refuses, under every spelling of its id", async () => {
    // ACA-2778: tenancy's guard judges the organization the id names, not the id's spelling (acc_
    // with its body in upper case, or the raw uuid the database also reads).
    const refused = { authData: { ...C.owner.auth, orgSignInRequired: [C.id] } };
    const before = await revision();
    const uuid = fromPublicId("account", C.id);
    for (const id of [C.id, `acc_${C.id.slice(4).toUpperCase()}`, uuid, uuid.toUpperCase()]) {
      expect(await code(identity.getOrganizationSso({ id }, refused))).toBe("failed_precondition");
      expect(
        await code(
          identity.saveOrganizationSso(
            { idempotencyKey: idem(), id, revision: before, ...connection([]) },
            refused,
          ),
        ),
      ).toBe("failed_precondition");
      expect(await code(identity.organizationScim({ id, enabled: true }, refused))).toBe(
        "failed_precondition",
      );
      expect(await code(identity.organizationSecurityEvents({ id }, refused))).toBe(
        "failed_precondition",
      );
    }
    expect(await revision()).toBe(before);
  });
});

describe("taking over an unverified account", () => {
  it("drops its password and sessions before a provider or SCIM claims it", async () => {
    const email = `${testSlug("pre")}@example.org`;
    const { userId } = await identity.createUser({
      email,
      name: "Pre Claim",
      password: "an-impostor-password-123",
      givenName: "Pre",
      familyName: "Claim",
      verified: false,
      sendVerification: false,
    });
    const before = await db.queryRow<{ n: number }>`
      SELECT count(*)::int AS n FROM account a JOIN "user" u ON u.id = a."userId"
      WHERE u.email = ${email} AND a."providerId" = 'credential'`;
    expect(before?.n).toBe(1);
    await secureClaimedAccount(userId);
    const after = await db.queryRow<{ n: number; verified: boolean }>`
      SELECT (SELECT count(*)::int FROM account a WHERE a."userId" = u.id AND a."providerId" = 'credential') AS n,
             u."emailVerified" AS verified
      FROM "user" u WHERE u.email = ${email}`;
    expect(after).toEqual({ n: 0, verified: true });
  });

  it("reads a provider's second factor from the authentication context only", () => {
    expect(
      authnContextsOf(
        "<saml:AuthnContext><saml:AuthnContextClassRef>http://schemas.microsoft.com/claims/multipleauthn</saml:AuthnContextClassRef></saml:AuthnContext>",
      ),
    ).toEqual(["http://schemas.microsoft.com/claims/multipleauthn"]);
    expect(
      authnContextsOf(
        '<saml:Attribute Name="groups"><saml:AttributeValue>mfa-exempt</saml:AttributeValue></saml:Attribute>',
      ),
    ).toEqual([]);
  });
});

describe("SAML certificate", () => {
  it("is kept by fingerprint and expiry; junk is refused", () => {
    const c = parseCertificate(TEST_CERT);
    expect(c.fingerprint).toMatch(/^[0-9a-f]{64}$/);
    expect(c.notAfter.getTime()).toBeGreaterThan(Date.now());
    expect(() => parseCertificate("not a certificate")).toThrow();
  });
});
