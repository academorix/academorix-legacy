import { newPublicId, withGlobal, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { tenancy, structure } from "~encore/clients";

import type { AuthData } from "../lib/auth-data";
import { authAs, grant, idem, testSlug } from "../lib/testing";
import { SeasonRow } from "./entities";
import { getOrm } from "./orm";

/*
 * Tenant isolation: tenant B gets zero rows / not_found for tenant A's data on
 * list, get, update, and a query outside withTenant sees nothing (RLS fail-closed).
 */

interface Side {
  tenantId: string;
  rootScopeId: string;
  owner: AuthData;
  coach: AuthData;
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
    rootScopeId: t.rootScopeId,
    owner: authAs({
      tenantID: t.tenantId,
      grants: [grant("owner", t.rootPath)],
      name: `${label} owner`,
    }),
    coach: authAs({
      tenantID: t.tenantId,
      grants: [grant("coach", t.rootPath)],
      name: `${label} coach`,
    }),
  };
}

describe("structure isolation", () => {
  let A: Side;
  let B: Side;
  let seasonA: string;

  beforeAll(async () => {
    A = await provision("sta");
    B = await provision("stb");
    // A season in tenant A, written through the ORM inside A's tenant context.
    seasonA = newPublicId("season");
    const orm = await getOrm();
    await withTenant(orm, A.owner, async (em) => {
      em.create(SeasonRow, {
        id: seasonA,
        tenantId: A.tenantId,
        organizationScopeId: A.rootScopeId,
        name: "2026/27",
        status: "upcoming",
        startsOn: new Date("2026-09-01"),
        endsOn: new Date("2027-06-30"),
        ageCutoff: new Date("2026-12-31"),
        createdAt: new Date(),
        updatedAt: new Date(),
      });
      await em.flush();
    });
  });

  it("list: B's seasons holds none of A's", async () => {
    const orm = await getOrm();
    const inA = await withTenant(orm, A.owner, (em) => em.find(SeasonRow, {}));
    expect(inA.map((s) => s.id as string)).toContain(seasonA);
    const bSeasons = await withTenant(orm, B.owner, (em) => em.find(SeasonRow, {}));
    expect(bSeasons).toEqual([]);
  });

  it("RLS fail-closed: a query without withTenant sees zero rows", async () => {
    const orm = await getOrm();
    const rows = await withGlobal(orm, (em) =>
      em.execute<{ n: number }[]>("SELECT count(*)::int AS n FROM structure_seasons"),
    );
    expect(rows[0]?.n).toBe(0);
  });

  it("ORM guard: a tenant entity query outside withTenant is refused", async () => {
    const orm = await getOrm();
    await expect(orm.em.fork().find(SeasonRow, {})).rejects.toThrow(/filter 'tenant'/);
  });

  it("tenant B cannot insert a season for tenant A (RLS WITH CHECK)", async () => {
    const orm = await getOrm();
    await expect(
      withTenant(orm, B.owner, async (em) => {
        em.create(SeasonRow, {
          id: newPublicId("season"),
          tenantId: A.tenantId,
          organizationScopeId: A.rootScopeId,
          name: "Stolen",
          status: "upcoming",
          startsOn: new Date("2026-09-01"),
          endsOn: new Date("2027-06-30"),
          ageCutoff: new Date("2026-12-31"),
          createdAt: new Date(),
          updatedAt: new Date(),
        });
        await em.flush();
      }),
    ).rejects.toThrow();
  });

  it("authorisation: a coach cannot create seasons", async () => {
    await expect(
      structure.createSeason(
        {
          idempotencyKey: idem(),
          organizationScopeId: A.rootScopeId,
          name: "2027/28",
          startsOn: "2027-09-01",
          endsOn: "2028-06-30",
          ageCutoff: "2027-12-31",
        },
        { authData: A.coach },
      ),
    ).rejects.toMatchObject({ code: "permission_denied" });
  });

  it("update: B changing the status of A's season is not_found", async () => {
    await expect(
      structure.updateSeasonStatus({ id: seasonA, status: "active" }, { authData: B.owner }),
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("B's season list through the API holds none of A's", async () => {
    const mine = await structure.adminSeasons({ authData: B.owner });
    expect(mine.seasons.map((s) => s.id)).not.toContain(seasonA);
  });
});
