import { newPublicId, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { iam, accounts as identity, tenancy } from "~encore/clients";

import { authAs, grant, idem, testSlug } from "#lib/testing";
import { GrantRow } from "../database/entities/entities";
import { getOrm } from "../database/orm";

/** A real member of the academy (createGrant refuses anyone else). */
async function member(tenantId: string): Promise<string> {
  const userId = newPublicId("user");
  await identity.addMembership({ userId, tenantId, personas: [], requireVerified: false });
  return userId;
}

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

describe("iam isolation", () => {
  let A: Awaited<ReturnType<typeof provision>>;
  let B: Awaited<ReturnType<typeof provision>>;
  let grantA: { id: string; subjectUserId: string };

  beforeAll(async () => {
    A = await provision("a");
    B = await provision("b");
    const g = await iam.createGrant(
      {
        idempotencyKey: idem(),
        subjectUserId: await member(A.tenantId),
        role: "front_desk",
        scopeId: A.rootScopeId,
      },
      { authData: A.owner },
    );
    grantA = { id: g.id, subjectUserId: g.subjectUserId };
  });

  it("creates a grant on the node's path and resolves it for the subject", async () => {
    const r = await iam.resolve({ userID: grantA.subjectUserId, tenantID: A.tenantId });
    expect(r.grantedPaths).toEqual([A.rootPath]);
    expect(r.grants.map((g) => g.role)).toEqual(["front_desk"]);
    expect(r.version).toBeGreaterThan(0);
  });

  it("list: tenant B sees none of A's grants", async () => {
    const page = await iam.listGrants({}, { authData: B.owner });
    expect(page.items.map((g) => g.id)).not.toContain(grantA.id);
  });

  it("get: B reading A's grant is not_found", async () => {
    await expect(iam.getGrant({ id: grantA.id }, { authData: B.owner })).rejects.toMatchObject({
      code: "not_found",
    });
  });

  it("update: B changing A's grant is not_found", async () => {
    await expect(
      iam.updateGrant({ idempotencyKey: idem(), id: grantA.id, note: "x" }, { authData: B.owner }),
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("delete (revoke): B revoking A's grant is not_found", async () => {
    await expect(iam.revokeGrant({ id: grantA.id }, { authData: B.owner })).rejects.toMatchObject({
      code: "not_found",
    });
  });

  it("resolve: A's subject has no grants in tenant B", async () => {
    const r = await iam.resolve({ userID: grantA.subjectUserId, tenantID: B.tenantId });
    expect(r.grants).toEqual([]);
  });

  it("RLS fail-closed: a query without withTenant sees zero rows", async () => {
    const orm = await getOrm();
    const rows = await orm.em
      .fork()
      .getConnection()
      .execute("SELECT count(*)::int AS n FROM grants");
    expect(rows[0]?.n).toBe(0);
  });

  it("ORM guard: a tenant entity query outside withTenant is refused", async () => {
    const orm = await getOrm();
    await expect(orm.em.fork().find(GrantRow, {})).rejects.toThrow(/filter 'tenant'/);
  });

  it("scope filter: a grant holder sees only grants at or under their paths", async () => {
    const team = await tenancy.saveScopeNode(
      { idempotencyKey: idem(), type: "team", parentId: A.rootScopeId, name: "U12" },
      { authData: A.owner },
    );
    const g2 = await iam.createGrant(
      {
        idempotencyKey: idem(),
        subjectUserId: await member(A.tenantId),
        role: "coach",
        scopeId: team.id,
      },
      { authData: A.owner },
    );
    const teamAdmin = authAs({ tenantID: A.tenantId, grants: [grant("admin", team.path)] });
    const page = await iam.listGrants({}, { authData: teamAdmin });
    expect(page.items.map((g) => g.id)).toEqual([g2.id]);
    const orm = await getOrm();
    const all = await withTenant(orm, { tenantID: A.tenantId }, (em) => em.find(GrantRow, {}));
    expect(all.length).toBeGreaterThanOrEqual(2);
  });

  it("no escalation: an admin cannot give the restricted DSL role", async () => {
    const admin = authAs({ tenantID: A.tenantId, grants: [grant("admin", A.rootPath)] });
    await expect(
      iam.createGrant(
        {
          idempotencyKey: idem(),
          subjectUserId: await member(A.tenantId),
          role: "dsl",
          scopeId: A.rootScopeId,
        },
        { authData: admin },
      ),
    ).rejects.toMatchObject({ code: "permission_denied" });
  });

  it("revoke bumps the version and is idempotent", async () => {
    const before = await iam.resolve({ userID: grantA.subjectUserId, tenantID: A.tenantId });
    const r1 = await iam.revokeGrant({ id: grantA.id }, { authData: A.owner });
    const r2 = await iam.revokeGrant({ id: grantA.id }, { authData: A.owner });
    expect(r1.status).toBe("revoked");
    expect(r2.revokedAt).toBe(r1.revokedAt);
    const after = await iam.resolve({ userID: grantA.subjectUserId, tenantID: A.tenantId });
    expect(after.version).toBe(before.version + 1);
    expect(after.grants).toEqual([]);
  });
});
