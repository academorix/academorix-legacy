import { withTenant } from "@academorix/db";
import { describe, expect, it, beforeAll } from "vitest";
import { tenancy } from "~encore/clients";

import { authAs, grant, idem, testSlug } from "../../lib/testing";
import { ScopeRow } from "./entities";
import { getOrm } from "./orm";

/*
 * Tenant isolation, both layers: tenant B gets zero rows / not_found for tenant A's data on
 * list / get / update, and a query outside withTenant sees nothing (RLS fail-closed) or is
 * refused by the ORM tenant filter.
 */

async function provision(label: string) {
  const slug = testSlug(label);
  const t = await tenancy.provisionTenant({
    accountId: null,
    accountName: `${label} group`,
    slug,
    name: `${label} academy`,
    businessType: "academy",
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [{ sportKey: "football", enabled: true }],
    flags: {},
    scopeConfig: { enabled: ["academy", "branch", "team"] },
  });
  const owner = authAs({ tenantID: t.tenantId, grants: [grant("owner", t.rootPath)] });
  return { ...t, owner };
}

describe("tenancy isolation", () => {
  let A: Awaited<ReturnType<typeof provision>>;
  let B: Awaited<ReturnType<typeof provision>>;
  let branchA: { id: string; path: string };

  beforeAll(async () => {
    A = await provision("a");
    B = await provision("b");
    const n = await tenancy.saveScopeNode(
      { idempotencyKey: idem(), type: "branch", parentId: A.rootScopeId, name: "North Campus" },
      { authData: A.owner },
    );
    branchA = { id: n.id, path: n.path };
  });

  it("creates a node provisioning → active under the parent path", async () => {
    expect(branchA.path).toBe(`${A.rootPath}.north_campus`);
    const r = await tenancy.resolveScope({ scopeId: branchA.id }, { authData: A.owner });
    expect(r.status).toBe("active");
  });

  it("list: B's snapshot holds none of A's nodes", async () => {
    const orm = await getOrm();
    const bNodes = await withTenant(orm, { tenantID: B.tenantId }, (em) => em.find(ScopeRow, {}));
    expect(bNodes.map((n) => n.id)).not.toContain(branchA.id);
    expect(bNodes.every((n) => n.tenantId === B.tenantId)).toBe(true);
  });

  it("get: B resolving A's node is not_found", async () => {
    await expect(
      tenancy.resolveScope({ scopeId: branchA.id }, { authData: B.owner }),
    ).rejects.toMatchObject({
      code: "not_found",
    });
  });

  it("update: B renaming A's node is not_found", async () => {
    await expect(
      tenancy.saveScopeNode(
        {
          idempotencyKey: idem(),
          id: branchA.id,
          type: "branch",
          parentId: A.rootScopeId,
          name: "Hijacked",
        },
        { authData: B.owner },
      ),
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("move / archive: B cannot re-parent A's node under its own root", async () => {
    await expect(
      tenancy.saveScopeNode(
        {
          idempotencyKey: idem(),
          id: branchA.id,
          type: "branch",
          parentId: B.rootScopeId,
          name: "North Campus",
        },
        { authData: B.owner },
      ),
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("RLS fail-closed: a query without withTenant sees zero rows", async () => {
    const orm = await getOrm();
    const rows = await orm.em
      .fork()
      .getConnection()
      .execute("SELECT count(*)::int AS n FROM scopes");
    expect(rows[0]?.n).toBe(0);
  });

  it("ORM guard: a tenant entity query outside withTenant is refused", async () => {
    const orm = await getOrm();
    await expect(orm.em.fork().find(ScopeRow, {})).rejects.toThrow(/filter 'tenant'/);
  });

  it("authorisation: a coach cannot change the structure", async () => {
    const coach = authAs({ tenantID: A.tenantId, grants: [grant("coach", branchA.path)] });
    await expect(
      tenancy.saveScopeNode(
        { idempotencyKey: idem(), type: "team", parentId: branchA.id, name: "U10" },
        { authData: coach },
      ),
    ).rejects.toMatchObject({ code: "permission_denied" });
  });

  it("level migration preview runs as a dry run", async () => {
    const r = await tenancy.setScopeLevels(
      { idempotencyKey: idem(), config: { enabled: ["academy", "team"] }, dryRun: true },
      { authData: A.owner },
    );
    expect(r.applied).toBe(false);
    expect(r.preview.removed.map((x) => x.node.id)).toContain(branchA.id);
  });
});
