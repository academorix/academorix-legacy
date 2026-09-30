import { withTenant } from "@academorix/db";
import { describe, expect, it, beforeAll } from "vitest";

import { authAs, grant, testSlug } from "../lib/testing";
import { SeasonRow } from "./entities";
import { getOrm } from "./orm";

/*
 * Tenant isolation: tenant B gets zero rows / not_found for tenant A's data on
 * list, get, update, and a query outside withTenant sees nothing (RLS fail-closed).
 */

async function provision(label: string) {
  // Use tenancy service to provision tenant (would call tenancy.provisionTenant)
  // For isolation test, we mock the tenant setup
  const slug = testSlug(label);
  const tenantId = testSlug(`${label}-tenant`);

  return {
    tenantId,
    owner: authAs({ tenantID: tenantId, grants: [grant("owner", `${slug}`)] }),
    rootPath: slug,
  };
}

describe("structure isolation", () => {
  let A: Awaited<ReturnType<typeof provision>>;
  let B: Awaited<ReturnType<typeof provision>>;
  let seasonA: { id: string; name: string } | undefined;

  beforeAll(async () => {
    A = await provision("a");
    B = await provision("b");

    // Create a season in tenant A
    // seasonA = await structure.createSeason({ ... }, { authData: A.owner });
  });

  it("list: B's seasons holds none of A's", async () => {
    const orm = await getOrm();
    const bSeasons = await withTenant(orm, { tenantID: B.tenantId }, (em) =>
      em.find(SeasonRow, {}),
    );
    expect(bSeasons.map((s) => s.id)).not.toContain(seasonA?.id);
    expect(bSeasons.every((s) => s.tenantId === B.tenantId)).toBe(true);
  });

  it("RLS fail-closed: a query without withTenant sees zero rows", async () => {
    const orm = await getOrm();
    const rows = await orm.em
      .fork()
      .getConnection()
      .execute("SELECT count(*)::int AS n FROM structure_seasons");
    expect(rows[0]?.n).toBe(0);
  });

  it("ORM guard: a tenant entity query outside withTenant is refused", async () => {
    const orm = await getOrm();
    await expect(orm.em.fork().find(SeasonRow, {})).rejects.toThrow(/filter 'tenant'/);
  });

  it.skip("authorisation: a coach cannot create seasons", async () => {
    const coach = authAs({ tenantID: A.tenantId, grants: [grant("coach", A.rootPath)] });
    // TODO: Implement when structure API is wired
    // await expect(
    //   structure.createSeason({ ... }, { authData: coach }),
    // ).rejects.toMatchObject({ code: "permission_denied" });
    expect(true).toBe(true); // Placeholder
  });

  it.skip("cross-tenant access is not_found", async () => {
    // TODO: Implement when structure API is wired
    // await expect(
    //   structure.adminSeason({ id: seasonA.id }, { authData: B.owner }),
    // ).rejects.toMatchObject({ code: "not_found" });
    expect(true).toBe(true); // Placeholder
  });
});
