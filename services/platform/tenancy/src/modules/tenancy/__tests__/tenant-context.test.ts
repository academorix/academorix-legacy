import { newPublicId } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { tenancy } from "~encore/clients";

import { authAs, grant, idem, testSlug } from "../../../../../../lib/testing";

/*
 * tenant-context.ts: the tenant context every screen reads, the console's archive for teams and
 * branches, and the invoicing map commerce reads (masked numbers only).
 */

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

async function academy(tag: string) {
  const t = await tenancy.provisionTenant({
    accountId: null,
    accountName: `${tag} group`,
    slug: testSlug(tag),
    name: `${tag} academy`,
    businessType: "academy",
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [{ sportKey: "football", enabled: true }],
    flags: {},
    scopeConfig: { enabled: ["academy", "region", "branch", "team"] },
  });
  const owner = authAs({ tenantID: t.tenantId, grants: [grant("owner", t.rootPath)] });
  return { ...t, owner };
}

let A: Awaited<ReturnType<typeof academy>>;
let B: Awaited<ReturnType<typeof academy>>;
let branchId: string;
let emptyBranchId: string;
let teamId: string;
let seasonId: string;

beforeAll(async () => {
  A = await academy("tctx");
  B = await academy("tctxb");
  const as = { authData: A.owner };
  const s = await tenancy.adminStructure(as);
  const base = {
    organizationScopeId: s.organizations[0]!.organization.scopeId,
    regionId: s.regions[0]!.id,
    address: "Al Wasl Rd",
    city: "Dubai",
    sports: ["football"],
    capacity: 100,
    facilities: [],
  };
  branchId = (await tenancy.upsertBranch({ idempotencyKey: idem(), ...base, name: "Downtown" }, as))
    .scopeId;
  emptyBranchId = (
    await tenancy.upsertBranch({ idempotencyKey: idem(), ...base, name: "Marina" }, as)
  ).scopeId;
  const season = await tenancy.createSeason(
    {
      idempotencyKey: idem(),
      name: "2026/27",
      startsOn: "2026-09-01",
      endsOn: "2027-06-30",
      ageCutoff: "2026-12-31",
    },
    as,
  );
  seasonId = season.id;
  await tenancy.updateSeasonStatus({ idempotencyKey: idem(), seasonId, status: "active" }, as);
  teamId = (
    await tenancy.upsertTeam(
      {
        idempotencyKey: idem(),
        branchScopeId: branchId,
        seasonId,
        name: "U10 Lions",
        sportKey: "football",
        ageGroup: "U10",
        level: "development",
        capacity: 18,
        coaches: [],
      },
      as,
    )
  ).id;
});

describe("tenantContext", () => {
  it("returns the tenant, its regions, branches and seasons with the active one", async () => {
    const c = await tenancy.tenantContext({ authData: A.owner });
    expect(c.tenant).toMatchObject({ id: A.tenantId, reportingCurrency: "AED" });
    expect(c.regions.length).toBeGreaterThan(0);
    expect(c.branches.map((b) => b.scopeId)).toEqual(
      expect.arrayContaining([branchId, emptyBranchId]),
    );
    expect(c.activeSeasonId).toBe(seasonId);
  });

  it("is per tenant: the second academy sees none of the first's branches", async () => {
    const c = await tenancy.tenantContext({ authData: B.owner });
    expect(c.tenant.id).toBe(B.tenantId);
    expect(c.branches.map((b) => b.scopeId)).not.toContain(branchId);
    expect(c.seasons).toEqual([]);
  });
});

describe("archiveStructure", () => {
  it("refuses a branch with an active team; archives an empty one (and again is a no-op)", async () => {
    const as = { authData: A.owner };
    const r = await tenancy.archiveStructure(
      { idempotencyKey: idem(), resource: "branches", ids: [branchId, emptyBranchId] },
      as,
    );
    expect(r.archived).toEqual([emptyBranchId]);
    expect(r.failed[0]).toMatchObject({ id: branchId });
    const again = await tenancy.archiveStructure(
      { idempotencyKey: idem(), resource: "branches", ids: [emptyBranchId] },
      as,
    );
    expect(again.archived).toEqual([emptyBranchId]);
    const c = await tenancy.tenantContext(as);
    expect(c.branches.map((b) => b.scopeId)).not.toContain(emptyBranchId);
  });

  it("archives a team with no one enrolled; the branch can go after it", async () => {
    const as = { authData: A.owner };
    const r = await tenancy.archiveStructure(
      { idempotencyKey: idem(), resource: "teams", ids: [teamId] },
      as,
    );
    expect(r).toEqual({ archived: [teamId], failed: [] });
    const teams = await tenancy.adminTeams(as);
    expect(teams.teams.find((t) => t.team.id === teamId)?.team.status).toBe("archived");
    const b = await tenancy.archiveStructure(
      { idempotencyKey: idem(), resource: "branches", ids: [branchId] },
      as,
    );
    expect(b.archived).toEqual([branchId]);
  });

  it("is not found for another academy's ids, refuses other resources and non-editors", async () => {
    const r = await tenancy.archiveStructure(
      { idempotencyKey: idem(), resource: "teams", ids: [teamId] },
      { authData: B.owner },
    );
    expect(r.archived).toEqual([]);
    expect(r.failed[0]?.reason).toMatch(/not found/);
    expect(
      await code(
        tenancy.archiveStructure(
          { idempotencyKey: idem(), resource: "athletes", ids: [teamId] },
          { authData: A.owner },
        ),
      ),
    ).toBe("invalid_argument");
    const coach = authAs({ tenantID: A.tenantId, grants: [grant("coach", A.rootPath)] });
    expect(
      await code(
        tenancy.archiveStructure(
          { idempotencyKey: idem(), resource: "branches", ids: [emptyBranchId] },
          { authData: coach },
        ),
      ),
    ).toBe("permission_denied");
  });
});

describe("invoicingMap", () => {
  it("masks tax numbers and resolves each node's entity (own or inherited)", async () => {
    const as = { authData: A.owner };
    const e = await tenancy.createBusinessEntity(
      {
        idempotencyKey: idem(),
        legalName: "TCtx Sports LLC",
        country: "AE",
        type: "company",
        vatNumber: "100123456700003",
        crNumber: "CN-998877",
        address: "Dubai",
      },
      as,
    );
    await tenancy.updateBusinessEntity(
      { idempotencyKey: idem(), id: e.id, patch: { assignedScopeIds: [A.rootScopeId] } },
      as,
    );
    const m = await tenancy.invoicingMap(as);
    const ent = m.entities.find((x) => x.id === e.id)!;
    expect(ent.vatNumberMasked).toMatch(/•+0003$/);
    expect(JSON.stringify(m)).not.toContain("100123456700003");
    expect(ent.missing).toEqual([]);
    const root = m.scopes.find((s) => s.scopeId === A.rootScopeId)!;
    expect(root).toMatchObject({ entityId: e.id, inheritedFrom: null, depth: 0 });
    expect(m.scopes.every((s) => s.kind !== "team")).toBe(true);
    const other = await tenancy.invoicingMap({ authData: B.owner });
    expect(other.entities.map((x) => x.id)).not.toContain(e.id);
  });
});

/* The business-entity half of the fixture's archiveRecords (the retired fixture adapter's archive tests). */
describe("business entities archive through their own status endpoint", () => {
  it("archives an entity (idempotent), keeps it listed as archived; unknown ids are not found", async () => {
    const as = { authData: A.owner };
    const e = await tenancy.createBusinessEntity(
      {
        idempotencyKey: idem(),
        legalName: "TCtx Archive LLC",
        country: "AE",
        type: "company",
        vatNumber: "100765432100003",
        crNumber: "CN-445566",
        address: "Dubai",
      },
      as,
    );
    const r = await tenancy.setBusinessEntityStatus(
      { idempotencyKey: idem(), id: e.id, status: "archived" },
      as,
    );
    expect(r.status).toBe("archived");
    const again = await tenancy.setBusinessEntityStatus(
      { idempotencyKey: idem(), id: e.id, status: "archived" },
      as,
    );
    expect(again.status).toBe("archived");
    const list = await tenancy.businessEntities(as);
    expect(list.entities.find((x) => x.id === e.id)?.status).toBe("archived");
    expect(
      await code(
        tenancy.setBusinessEntityStatus(
          { idempotencyKey: idem(), id: newPublicId("entity"), status: "archived" },
          as,
        ),
      ),
    ).toBe("not_found");
    const coach = authAs({ tenantID: A.tenantId, grants: [grant("coach", A.rootPath)] });
    expect(
      await code(
        tenancy.setBusinessEntityStatus(
          { idempotencyKey: idem(), id: e.id, status: "archived" },
          { authData: coach },
        ),
      ),
    ).toBe("permission_denied");
  });
});
