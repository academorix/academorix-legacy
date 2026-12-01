import { newPublicId, withGlobal, withTenant } from "@academorix/db";
import { describe, expect, it } from "vitest";

import { getOrm as peopleOrm } from "../../../academorix/academy/people/src/database/orm";
import { TenantPlanRow } from "../../identity/tenancy/src/database/entities/entities";
import { getOrm as tenancyOrm } from "../../identity/tenancy/src/database/orm";

/*
 * Guards for what the per-service isolation tests silently assume about the environment.
 *
 * 1. The ORM's sessions honour RLS. A superuser / BYPASSRLS platform role (Encore Cloud's test
 *    cluster) ignores every policy, FORCE included; @academorix/db confines such sessions to a
 *    role that can't bypass (rls-role.ts). Whatever role this run got, the ORM's must not bypass.
 * 2. Every service's handlers run in one process, and MikroORM resolves the "current"
 *    EntityManager from an AsyncLocalStorage transaction context. A handler reached in-process
 *    from inside another service's withTenant must still work on its own ORM.
 */

interface RoleRow {
  user: string;
  superuser: boolean;
  bypassrls: boolean;
}

const ROLE_SQL = `SELECT current_user AS "user", rolsuper AS superuser, rolbypassrls AS bypassrls
FROM pg_roles WHERE rolname = current_user`;

describe("ORM sessions and RLS", () => {
  it("no ORM session bypasses row-level security — pooled, global or tenant", async () => {
    for (const getOrm of [tenancyOrm, peopleOrm]) {
      const orm = await getOrm();
      const raw = await orm.em.fork().getConnection().execute<RoleRow[]>(ROLE_SQL);
      const global = await withGlobal(orm, (em) => em.execute<RoleRow[]>(ROLE_SQL));
      const tenant = await withTenant(orm, { tenantID: newPublicId("tenant") }, (em) =>
        em.execute<RoleRow[]>(ROLE_SQL),
      );
      for (const r of [raw[0], global[0], tenant[0]])
        expect(r).toMatchObject({ superuser: false, bypassrls: false });
    }
  });

  it("a tenant transaction opened by one service doesn't capture another service's ORM", async () => {
    const people = await peopleOrm();
    const tenancy = await tenancyOrm();
    const ctx = { tenantID: newPublicId("tenant") };
    const plans = await withTenant(people, ctx, () =>
      withTenant(tenancy, ctx, (em) => em.find(TenantPlanRow, {})),
    );
    expect(plans).toEqual([]);
  });
});
