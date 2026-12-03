import { randomBytes } from "node:crypto";

import { fromPublicId, newPublicId } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { identity, iam, tenancy } from "~encore/clients";

import { authAs, grant, idem, testSlug } from "#lib/testing";
import { resolveAuth } from "../services/auth.service";
import { getAuth } from "../services/better-auth.service";
import { MembershipRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { sessionRotationGate } from "../actions/session-rotation";

// ACA-2769: these tests run with session rotation on (`identity.sessionRotation`), whatever the
// environment's default for the flag.
beforeAll(() => {
  sessionRotationGate.flag = async () => true;
});

// A throwaway credential minted per run — never a fixed value in a file.
const password = randomBytes(18).toString("base64url");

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

describe("identity: auth handler, switch-tenant, membership isolation", () => {
  let A: Awaited<ReturnType<typeof provision>>;
  let B: Awaited<ReturnType<typeof provision>>;
  let user: { userId: string; personId: string };
  let token = "";
  const email = `${testSlug("u")}@example.test`;

  beforeAll(async () => {
    A = await provision("a");
    B = await provision("b");
    user = await identity.createUser({
      email,
      name: "Sara Haddad",
      password,
      givenName: "Sara",
      familyName: "Haddad",
    });
    await identity.addMembership({
      userId: user.userId,
      tenantId: A.tenantId,
      personas: ["family"],
    });
    await iam.createGrant(
      {
        idempotencyKey: idem(),
        subjectUserId: user.userId,
        role: "front_desk",
        scopeId: A.rootScopeId,
      },
      { authData: A.owner },
    );
    const s = await getAuth().api.signInEmail({ body: { email, password } });
    token = s.token;
  });

  it("a bearer session resolves to AuthData with no tenant until one is entered", async () => {
    const a = await resolveAuth({ authorization: `Bearer ${token}` });
    expect(a.userID).toBe(user.userId);
    expect(a.personID).toBe(user.personId);
    expect(a.method).toBe("bearer");
    expect(a.tenantID).toBeNull();
    expect(a.grants).toEqual([]);
  });

  it("switch-tenant: a tenant the caller doesn't belong to is not_found (no existence leak)", async () => {
    const a = await resolveAuth({ authorization: `Bearer ${token}` });
    await expect(
      identity.switchTenant({ idempotencyKey: idem(), tenantId: B.tenantId }, { authData: a }),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(
      identity.switchTenant(
        { idempotencyKey: idem(), tenantId: newPublicId("tenant") },
        { authData: a },
      ),
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("switch-tenant into a membership sets the session tenant; grants follow", async () => {
    const a = await resolveAuth({ authorization: `Bearer ${token}` });
    const snap = await identity.switchTenant(
      { idempotencyKey: idem(), tenantId: A.tenantId },
      { authData: a },
    );
    expect(snap.tenant.id).toBe(A.tenantId);
    expect(snap.memberships.map((m) => m.tenant.id)).toEqual([A.tenantId]);
    // The switch replaced the session's token (ACA-2769): the old one is refused from now on.
    const old = token;
    token = snap.sessionToken ?? token;
    expect(token).not.toBe(old);
    await expect(resolveAuth({ authorization: `Bearer ${old}` })).rejects.toMatchObject({
      code: "unauthenticated",
    });
    const after = await resolveAuth({ authorization: `Bearer ${token}`, scopePath: A.rootPath });
    expect(after.tenantID).toBe(A.tenantId);
    expect(after.grantedPaths).toEqual([A.rootPath]);
    expect(after.activeScopePath).toBe(A.rootPath);
    expect(after.permissions).toContain("athletes.create");
  });

  it("a JWKS-verified JWT carries the session's tenant (mobile / M2M)", async () => {
    const { token: jwt } = await getAuth().api.getToken({
      headers: new Headers({ authorization: `Bearer ${token}` }),
    });
    const a = await resolveAuth({ authorization: `Bearer ${jwt}` });
    expect(a.method).toBe("jwt");
    expect(a.userID).toBe(user.userId);
    expect(a.tenantID).toBe(A.tenantId);
    // The session it was minted from (`sid`), so switch-tenant can serve the mobile app.
    expect(a.sessionRef).toBe((await resolveAuth({ authorization: `Bearer ${token}` })).sessionRef);
  });

  it("X-Scope-Path outside the caller's grants is dropped", async () => {
    const a = await resolveAuth({ authorization: `Bearer ${token}`, scopePath: B.rootPath });
    expect(a.activeScopePath).toBeNull();
  });

  it("X-Tenant-Hint (ADR 0014 §5): a member's hint wins per request; a foreign one falls back", async () => {
    const C = await provision("c");
    await identity.addMembership({
      userId: user.userId,
      tenantId: C.tenantId,
      personas: ["family"],
    });
    const bearer = `Bearer ${token}`;
    // Session default (A, from switch-tenant above) when the hint is absent or malformed.
    expect((await resolveAuth({ authorization: bearer })).tenantID).toBe(A.tenantId);
    expect((await resolveAuth({ authorization: bearer, tenantHint: "nope" })).tenantID).toBe(
      A.tenantId,
    );
    // Two tabs: the hint of a tenant the caller belongs to is used for that request only.
    const tabC = await resolveAuth({ authorization: bearer, tenantHint: C.tenantId });
    expect(tabC.tenantID).toBe(C.tenantId);
    expect(tabC.grantedPaths).not.toContain(A.rootPath);
    expect((await resolveAuth({ authorization: bearer })).tenantID).toBe(A.tenantId);
    // Foreign or unknown tenant: never entered, so its rows answer not_found under A's RLS.
    for (const foreign of [B.tenantId, newPublicId("tenant")]) {
      const a = await resolveAuth({ authorization: bearer, tenantHint: foreign });
      expect(a.tenantID).toBe(A.tenantId);
      expect(a.grantedPaths).not.toContain(B.rootPath);
    }
    await expect(
      identity.switchTenant(
        { idempotencyKey: idem(), tenantId: B.tenantId },
        { authData: await resolveAuth({ authorization: bearer, tenantHint: B.tenantId }) },
      ),
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("bad credentials are unauthenticated", async () => {
    await expect(resolveAuth({ authorization: "Bearer not-a-token" })).rejects.toMatchObject({
      code: "unauthenticated",
    });
    await expect(resolveAuth({})).rejects.toMatchObject({ code: "unauthenticated" });
  });

  it("lookup answers the same shape for known and unknown addresses", async () => {
    const known = await identity.lookup({ email });
    const unknown = await identity.lookup({ email: `nobody-${testSlug()}@example.test` });
    expect({ ...known, email: "" }).toEqual({ ...unknown, email: "" });
  });

  it("memberships RLS: tenant B's context sees none of A's memberships; no context sees none", async () => {
    const orm = await getOrm();
    const inB = await orm.em.fork().transactional(async (em) => {
      await em.execute("select set_config('app.tenant_id', ?, true)", [
        fromPublicId("tenant", B.tenantId),
      ]);
      return em.find(MembershipRow, {});
    });
    expect(inB).toEqual([]);
    const bare = await orm.em
      .fork()
      .getConnection()
      .execute("SELECT count(*)::int AS n FROM memberships");
    expect(bare[0]?.n).toBe(0);
  });

  it("staff persona (spec 054 D1): from the active tenant's grants only; dsl alone gets none", async () => {
    const inA = await identity.me({
      authData: authAs({
        tenantID: A.tenantId,
        userID: user.userId,
        grants: [grant("front_desk", A.rootPath)],
      }),
    });
    expect(inA.personas).toEqual(["family", "staff"]);

    const dslOnly = await identity.me({
      authData: authAs({
        tenantID: A.tenantId,
        userID: user.userId,
        grants: [grant("dsl", A.rootPath)],
      }),
    });
    expect(dslOnly.personas).toEqual(["family"]);

    // A's front-desk role never carries into B, where the caller holds nothing and is no member.
    const inB = await identity.me({
      authData: authAs({ tenantID: B.tenantId, userID: user.userId, grants: [] }),
    });
    expect(inB.personas).toEqual([]);
    expect(inB.personas).not.toContain("staff");

    // Never written to the membership row.
    const rows = await identity.myMemberships({
      authData: authAs({ tenantID: A.tenantId, userID: user.userId }),
    });
    expect(rows.memberships.flatMap((m) => m.personas)).not.toContain("staff");
  });

  it("myMemberships: a stranger sees none of this user's memberships", async () => {
    const stranger = authAs({ tenantID: A.tenantId });
    const r = await identity.myMemberships({ authData: stranger });
    expect(r.memberships).toEqual([]);
  });
});
