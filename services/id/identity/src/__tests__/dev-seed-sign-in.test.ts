import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from "jose";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { identity, tenancy } from "~encore/clients";

import { envConfig } from "#lib/env-config";
import { DEMO_ACCOUNTS } from "#lib/seed/demo-accounts";
import { testSlug } from "#lib/testing";
import {
  testEnvAllowed,
  testEnvOnly,
  type TestEnvAccess,
  type TestEnvDeps,
} from "#lib/test-env-only";
import { auditRecorded, type AuditRecordedV1 } from "../../../../platform/audit/src/infra/topics";
import { getAuth } from "../modules/identity/services/better-auth.service";
import { db } from "../infra/database";
import { handoffHash } from "../modules/console/services/console-handoff-redeem.service";
import {
  accessIdentityHash,
  isSeedAccount,
  onlyDemoAcademies,
  SEED_HANDOFF_TTL_MS,
  SEED_SIGN_IN_PATH,
  seedSignIn,
  SeedSignInRefused,
} from "../database/seeders/dev-seed-sign-in.seeder";
import { activeMembershipsOf } from "../modules/identity/services/membership-store.service";

/*
 * Dev tools "Sign in now" (dev-seed-sign-in.ts): seed accounts only, test environments only,
 * behind Cloudflare Access outside a local run, audited as `auth.dev_sign_in` with the Access
 * identity hashed. Access tokens here are signed with a key made in the test.
 */

const SEED = DEMO_ACCOUNTS.find((a) => a.email === "rami@elite.academy") ?? DEMO_ACCOUNTS.at(-1)!;
const LOCAL: TestEnvAccess = { kind: "local", accessIdentity: null };
const STAGING = { name: "staging-aws", type: "development", cloud: "aws" };
const PRODUCTION = { name: "production", type: "production", cloud: "aws" };
const ACCESS_EMAIL = "tester@figentra.com";
const WEB = "http://localhost:3200";

const adapter = async () => (await getAuth().$context).internalAdapter;
const refusalOf = (p: Promise<unknown>) =>
  p.then(
    () => "signed in",
    (e: unknown) => (e instanceof SeedSignInRefused ? e.reason : `threw ${String(e)}`),
  );
const sessionCount = async (userUuid: string) =>
  (await db.queryRow<{ n: number }>`
    SELECT count(*)::int AS n FROM "session" WHERE "userId" = ${userUuid}`)!.n;
const devSignIns = (spy: { mock: { calls: unknown[][] } }) =>
  spy.mock.calls.map((c) => c[0] as AuditRecordedV1).filter((m) => m.action === "auth.dev_sign_in");

/** Tenancy answers these as the demo seed's academies (a seeded database's answer). */
const asDemo = (...tenantIds: string[]) =>
  vi.spyOn(tenancy, "demoTenantIds").mockResolvedValue({ tenantIds });

/*
 * Tenancy's own answer, read before any mock. The suite shares its database with the tests that run the demo seed
 * (tenancy dev-seed, demo-topup, website demo-seed), and the seed gives every seed account a membership at its demo
 * academies (Elite, ...). Those are demo academies by the seed's own policy, so a stand-in answer is the real demo set
 * plus this file's test academy: every one of the account's academies must still be a demo academy.
 * Rule from 8d4ddec6da "feat(identity): seed sign-in also requires the account's academies to be demo academies"
 * (onlyDemoAcademies over every active membership); the seed's memberships come from 8b8fefdee8 "feat(backend): 15-day
 * trial + read-only, demo seed in the backend, ported fixture tests" (tenancy dev-seed.ts addMembership).
 */
const tenancyDemoTenantIds = tenancy.demoTenantIds;
const realDemoTenantIds = async (): Promise<string[]> => {
  try {
    return (await tenancyDemoTenantIds()).tenantIds;
  } catch {
    return [];
  }
};
/** The real demo academies plus these test academies, read afresh on every call (the seed may run meanwhile). */
const asDemoWithReal = (...tenantIds: string[]) =>
  vi.spyOn(tenancy, "demoTenantIds").mockImplementation(async () => ({
    tenantIds: [...(await realDemoTenantIds()), ...tenantIds],
  }));

/** A test academy (a fresh slug: never one of the demo world's). */
const provision = async (label: string) =>
  (
    await tenancy.provisionTenant({
      businessType: "academy",
      brandColor: "#123456",
      reportingCurrency: "AED",
      sports: [],
      flags: {},
      scopeConfig: { enabled: ["academy", "team"] },
      accountId: null,
      accountName: "Seed sign-in group",
      slug: testSlug(label),
      name: "Seed Sign-in Academy",
    })
  ).tenantId;

/** A seed account's user, made as the seed makes it. */
const ensureSeedUser = async (seed: (typeof DEMO_ACCOUNTS)[number]) => {
  const [givenName, ...rest] = seed.name.split(" ");
  return (
    await identity.ensureDemoAccount({
      email: seed.email,
      name: seed.name,
      givenName: givenName ?? seed.name,
      familyName: rest.join(" ") || seed.name,
      password: null,
      useDemoPasswordSecret: false,
    })
  ).userId;
};

let tenantId = "";
let seedUserId = "";
let seedUuid = "";
let deps: TestEnvDeps;
let accessToken = "";

beforeAll(async () => {
  ({ tenantId } = await tenancy.provisionTenant({
    businessType: "academy",
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [],
    flags: {},
    scopeConfig: { enabled: ["academy", "team"] },
    accountId: null,
    accountName: "Seed sign-in group",
    slug: testSlug("seedsi"),
    name: "Seed Sign-in Academy",
  }));
  const [givenName, ...rest] = SEED.name.split(" ");
  const made = await identity.ensureDemoAccount({
    email: SEED.email,
    name: SEED.name,
    givenName: givenName ?? SEED.name,
    familyName: rest.join(" ") || SEED.name,
    password: null,
    useDemoPasswordSecret: false,
  });
  seedUserId = made.userId;
  await identity.addMembership({ userId: seedUserId, tenantId, personas: ["family"] });
  seedUuid = (await db.queryRow<{ id: string }>`
    SELECT id FROM "user" WHERE lower(email) = ${SEED.email}`)!.id;

  const { privateKey, publicKey } = await generateKeyPair("RS256");
  const jwk = { ...(await exportJWK(publicKey)), kid: "k1", alg: "RS256" };
  deps = {
    config: { teamDomain: "figentra-test", audiences: ["aud-console"] },
    keys: createLocalJWKSet({ keys: [jwk] }),
  };
  accessToken = await new SignJWT({ email: ACCESS_EMAIL })
    .setProtectedHeader({ alg: "RS256", kid: "k1" })
    .setIssuer("https://figentra-test.cloudflareaccess.com")
    .setAudience("aud-console")
    .setExpirationTime("5m")
    .sign(privateKey);
});

// The test academy stands in for a seeded demo academy, beside the real ones; a test that needs otherwise says so.
beforeEach(() => {
  asDemoWithReal(tenantId);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("Dev tools seed sign-in: where it answers", () => {
  it("production refuses: no route, and the guard says no even with a valid Access token", async () => {
    expect(testEnvAllowed(PRODUCTION)).toBe(false); // better-auth.ts never registers the plugin
    expect(await testEnvOnly(PRODUCTION, accessToken, deps)).toBeNull();
    expect(
      await testEnvOnly(
        { name: "production-aws", type: "production", cloud: "aws" },
        accessToken,
        deps,
      ),
    ).toBeNull();
  });

  it("staging refuses a missing or invalid Access token", async () => {
    expect(await testEnvOnly(STAGING, undefined, deps)).toBeNull();
    expect(await testEnvOnly(STAGING, `${accessToken}x`, deps)).toBeNull();
    expect(
      await testEnvOnly(STAGING, accessToken, {
        ...deps,
        config: { ...deps.config!, audiences: ["other"] },
      }),
    ).toBeNull();
    // Unset Access settings fail closed.
    expect(
      await testEnvOnly(STAGING, accessToken, {
        ...deps,
        config: { teamDomain: "", audiences: [] },
      }),
    ).toBeNull();
    expect(await testEnvOnly(STAGING, accessToken, deps)).toEqual({
      kind: "staging",
      accessIdentity: ACCESS_EMAIL,
    });
  });
});

describe("Dev tools seed sign-in: who may be signed in", () => {
  it("refuses an address that is not a seed account, even an existing account", async () => {
    const email = `${testSlug("not-seed")}@example.test`;
    const u = await identity.createUser({
      email,
      name: "Real Person",
      password: null,
      givenName: "Real",
      familyName: "Person",
    });
    const uuid = (await db.queryRow<{ id: string }>`SELECT id FROM "user" WHERE email = ${email}`)!
      .id;
    await identity.addMembership({ userId: u.userId, tenantId, personas: ["family"] });
    const spy = vi.spyOn(auditRecorded, "publish");
    expect(isSeedAccount(email)).toBe(false);
    expect(await refusalOf(seedSignIn(LOCAL, email, await adapter()))).toBe("not_seed_account");
    for (const lookalike of [`${SEED.email}.evil.test`, `x${SEED.email}`, ""])
      expect(await refusalOf(seedSignIn(LOCAL, lookalike, await adapter()))).toBe(
        "not_seed_account",
      );
    expect(await sessionCount(uuid)).toBe(0);
    expect(devSignIns(spy)).toEqual([]);
  });

  it("signs a seed account in: a real session, audited as auth.dev_sign_in", async () => {
    const spy = vi.spyOn(auditRecorded, "publish");
    const out = await seedSignIn(LOCAL, SEED.email.toUpperCase(), await adapter());
    expect(out.userId).toBe(seedUserId);
    expect(out.tenantIds).toContain(tenantId);
    const s = await getAuth().api.getSession({
      headers: new Headers({ authorization: `Bearer ${out.token}` }),
    });
    expect(s?.user.email).toBe(SEED.email);

    const rows = devSignIns(spy);
    const row = rows.find((m) => m.tenantId === tenantId);
    expect(rows).toHaveLength(out.tenantIds.length);
    expect(row).toMatchObject({
      action: "auth.dev_sign_in",
      actor: { userId: seedUserId, onBehalfOf: null },
      target: { type: "user", id: seedUserId },
      dedupeKey: `auth.dev_sign_in:${out.sessionId}:${tenantId}`,
    });
    expect(row!.changes).toEqual([
      { field: "environment", after: "local", class: "internal" },
      { field: "accessIdentityHash", after: null, class: "internal" },
    ]);
  });

  it("on staging the Access identity is in the audit row only as a salted hash", async () => {
    const access = await testEnvOnly(STAGING, accessToken, deps);
    expect(access).not.toBeNull();
    const spy = vi.spyOn(auditRecorded, "publish");
    const out = await seedSignIn(access!, SEED.email, await adapter());
    const row = devSignIns(spy).find((m) => m.tenantId === tenantId)!;
    const hash = row.changes.find((c) => c.field === "accessIdentityHash")?.after;
    expect(hash).toMatch(/^[0-9a-f]{32}$/);
    expect(hash).toBe(accessIdentityHash(ACCESS_EMAIL));
    expect(row.changes.find((c) => c.field === "environment")?.after).toBe("staging");
    expect(JSON.stringify(row)).not.toContain(ACCESS_EMAIL);
    expect(JSON.stringify(row)).not.toContain(out.token);
  });

  it("refuses a seed account in an academy the demo seed did not create (CTO ruling 27 Nov)", async () => {
    const spy = vi.spyOn(auditRecorded, "publish");
    const before = await sessionCount(seedUuid);
    // Tenancy says the demo academies are others.
    asDemo("ten_someone_else");
    expect(await refusalOf(seedSignIn(LOCAL, SEED.email, await adapter()))).toBe(
      "not_demo_academy",
    );
    // Tenancy's own answer: a fresh test slug is not one of the demo world's academies.
    vi.mocked(tenancy.demoTenantIds).mockRestore();
    expect(await refusalOf(seedSignIn(LOCAL, SEED.email, await adapter()))).toBe(
      "not_demo_academy",
    );
    // Tenancy refusing or failing refuses too (fail closed).
    vi.spyOn(tenancy, "demoTenantIds").mockRejectedValue(new Error("tenancy down"));
    expect(await refusalOf(seedSignIn(LOCAL, SEED.email, await adapter()))).toBe(
      "not_demo_academy",
    );
    expect(
      await refusalOf(
        seedSignIn(LOCAL, SEED.email, await adapter(), { demoTenantIds: async () => [] }),
      ),
    ).toBe("not_demo_academy");
    expect(await sessionCount(seedUuid)).toBe(before);
    expect(devSignIns(spy)).toEqual([]);
  });

  it("refuses a seed account that is also in a non-demo academy; all demo signs in", async () => {
    const other = DEMO_ACCOUNTS.find(
      (a) => a.email !== SEED.email && a.email !== "reem@elite.academy",
    )!;
    const otherId = await ensureSeedUser(other);
    const real = await provision("seedsi-real");
    await identity.addMembership({ userId: otherId, tenantId, personas: ["family"] });
    await identity.addMembership({ userId: otherId, tenantId: real, personas: ["family"] });
    const demoOf = (ids: string[]) => ({
      demoTenantIds: async () => [...(await realDemoTenantIds()), ...ids],
    });
    expect(
      await refusalOf(seedSignIn(LOCAL, other.email, await adapter(), demoOf([tenantId]))),
    ).toBe("not_demo_academy");
    const out = await seedSignIn(LOCAL, other.email, await adapter(), demoOf([tenantId, real]));
    // Exactly the account's academies: the two test academies plus any real demo academy the seed put it in
    // (8d4ddec6da: seedSignIn answers every active membership's academy, each one a demo academy).
    const demoNow = await realDemoTenantIds();
    const seeded = (await activeMembershipsOf(otherId))
      .map((m) => m.tenantId)
      .filter((t) => demoNow.includes(t));
    expect([...out.tenantIds].sort()).toEqual([...new Set([...seeded, tenantId, real])].sort());
  });

  it("onlyDemoAcademies: at least one academy, and every one a demo academy", () => {
    expect(onlyDemoAcademies(["ten_a"], ["ten_a", "ten_b"])).toBe(true);
    expect(onlyDemoAcademies(["ten_a", "ten_b"], ["ten_a", "ten_b"])).toBe(true);
    expect(onlyDemoAcademies(["ten_a", "ten_c"], ["ten_a", "ten_b"])).toBe(false);
    expect(onlyDemoAcademies([], ["ten_a"])).toBe(false);
    expect(onlyDemoAcademies(["ten_a"], [])).toBe(false);
  });

  it("if the audit entry can't be published, the session is deleted and the sign-in refused", async () => {
    const before = await sessionCount(seedUuid);
    vi.spyOn(auditRecorded, "publish").mockRejectedValueOnce(new Error("audit down"));
    expect(await refusalOf(seedSignIn(LOCAL, SEED.email, await adapter()))).toBe("not_recorded");
    expect(await sessionCount(seedUuid)).toBe(before);
  });
});

describe("POST /auth/dev/seed-sign-in (the route the drawer calls)", () => {
  const post = (path: string, body: unknown) =>
    getAuth().handler(
      new Request(`${envConfig().apiBaseUrl.replace(/\/$/, "")}/auth${path}`, {
        method: "POST",
        headers: { "content-type": "application/json", origin: WEB },
        body: JSON.stringify(body),
      }),
    );
  const call = (email: string, extra: { handoff?: boolean } = {}) =>
    post(SEED_SIGN_IN_PATH, { email, ...extra });

  it("sets a session cookie for a seed account", async () => {
    const spy = vi.spyOn(auditRecorded, "publish");
    const res = await call(SEED.email);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, userId: seedUserId });
    expect(res.headers.get("set-cookie") ?? "").toMatch(/session_token=/);
    expect(devSignIns(spy).some((m) => m.tenantId === tenantId)).toBe(true);
  });

  it("handoff (the staging console's Worker): no cookie, a one-time token redeemed once at the API", async () => {
    const res = await call(SEED.email, { handoff: true });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { ok: boolean; userId: string; handoff: string };
    expect(body).toMatchObject({ ok: true, userId: seedUserId });
    expect(body.handoff).toMatch(/^[\w-]{40,}$/);
    expect(res.headers.get("set-cookie") ?? "").not.toMatch(/session_token=/);
    expect(res.headers.get("set-auth-token")).toBeNull();
    // Only the token's hash is stored, for 60 s at most.
    const row = await db.queryRow<{ n: number; ttl: number }>`
      SELECT count(*)::int AS n,
        max(extract(epoch FROM expires_at - now()))::float AS ttl
      FROM console_handoff_tokens WHERE token_hash = ${handoffHash(body.handoff)}`;
    expect(row!.n).toBe(1);
    expect(row!.ttl).toBeLessThanOrEqual(SEED_HANDOFF_TTL_MS / 1000);
    expect(
      (await db.queryRow<{ n: number }>`
        SELECT count(*)::int AS n FROM console_handoff_tokens WHERE token_hash = ${body.handoff}`)!
        .n,
    ).toBe(0);

    const first = await post("/console-handoff/redeem", { token: body.handoff });
    expect(first.status).toBe(200);
    expect(first.headers.get("set-cookie") ?? "").toMatch(/session_token=/);
    const again = await post("/console-handoff/redeem", { token: body.handoff });
    expect(again.status).toBe(403);
  });

  it("refuses a seed account outside the demo academies with the same 403 (no cookie)", async () => {
    asDemo("ten_someone_else");
    const res = await call(SEED.email);
    expect(res.status).toBe(403);
    expect(((await res.json()) as { code?: string }).code).toBe("NOT_A_SEED_ACCOUNT");
    expect(res.headers.get("set-cookie") ?? "").not.toMatch(/session_token=/);
    const handoff = await call(SEED.email, { handoff: true });
    expect(handoff.status).toBe(403);
    expect(((await handoff.json()) as { handoff?: string }).handoff).toBeUndefined();
  });

  it("refuses any other address (403, no cookie)", async () => {
    const res = await call(`${testSlug("route-not-seed")}@example.test`);
    expect(res.status).toBe(403);
    expect(((await res.json()) as { code?: string }).code).toBe("NOT_A_SEED_ACCOUNT");
    expect(res.headers.get("set-cookie") ?? "").not.toMatch(/session_token=/);
  });
});
