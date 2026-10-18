import { newPublicId, withGlobal, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { tenancy, structure } from "~encore/clients";

import type { AuthData } from "../../lib/auth-data";
import { authAs, grant, testSlug } from "../../lib/testing";
import { RegionRow } from "./entities";
import { getOrm } from "./orm";

/*
 * Tenant isolation: tenant B gets zero rows for tenant A's data on list and through the API,
 * and a query outside withTenant sees nothing (RLS fail-closed). Seasons are tenancy's
 * (row 2.40) and covered by tenancy's isolation tests.
 */

interface Side {
  tenantId: string;
  owner: AuthData;
}

async function provision(label: string): Promise<Side> {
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
    scopeConfig: { enabled: ["academy", "branch", "team"] },
  });
  return {
    tenantId: t.tenantId,
    owner: authAs({
      tenantID: t.tenantId,
      grants: [grant("owner", t.rootPath)],
      name: `${label} owner`,
    }),
  };
}

const region = (tenantId: string, id: string, name: string) => ({
  id,
  tenantId,
  name,
  currency: "AED",
  taxRate: 500,
  countries: ["AE"],
  createdAt: new Date(),
  updatedAt: new Date(),
});

describe("structure isolation", () => {
  let A: Side;
  let B: Side;
  let regionA: string;

  beforeAll(async () => {
    A = await provision("sta");
    B = await provision("stb");
    // A region in tenant A, written through the ORM inside A's tenant context.
    regionA = newPublicId("region");
    const orm = await getOrm();
    await withTenant(orm, A.owner, async (em) => {
      em.create(RegionRow, region(A.tenantId, regionA, "Gulf"));
      await em.flush();
    });
  });

  it("list: B's regions hold none of A's", async () => {
    const orm = await getOrm();
    const inA = await withTenant(orm, A.owner, (em) => em.find(RegionRow, {}));
    expect(inA.map((r) => r.id as string)).toContain(regionA);
    const inB = await withTenant(orm, B.owner, (em) => em.find(RegionRow, {}));
    expect(inB).toEqual([]);
  });

  it("RLS fail-closed: a query without withTenant sees zero rows", async () => {
    const orm = await getOrm();
    const rows = await withGlobal(orm, (em) =>
      em.execute<{ n: number }[]>("SELECT count(*)::int AS n FROM structure_regions"),
    );
    expect(rows[0]?.n).toBe(0);
  });

  it("ORM guard: a tenant entity query outside withTenant is refused", async () => {
    const orm = await getOrm();
    await expect(orm.em.fork().find(RegionRow, {})).rejects.toThrow(/filter 'tenant'/);
  });

  it("tenant B cannot insert a region for tenant A (RLS WITH CHECK)", async () => {
    const orm = await getOrm();
    await expect(
      withTenant(orm, B.owner, async (em) => {
        em.create(RegionRow, region(A.tenantId, newPublicId("region"), "Stolen"));
        await em.flush();
      }),
    ).rejects.toThrow();
  });

  it("B's structure through the API holds none of A's regions", async () => {
    const mine = await structure.adminStructure({ authData: B.owner });
    expect(mine.regions.map((r) => r.id)).not.toContain(regionA);
  });
});
