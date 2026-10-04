import { fromPublicId, NoTenantError, TENANT_FILTER, type TenantFilterArgs } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";

/*
 * The application layer of tenant isolation (two layers, always): every statement on a tenant
 * table also carries an explicit `tenant_id = ?::uuid` predicate (INSERTs bind `tenant_id`),
 * so isolation never rests on RLS alone — Encore's build cluster connects as a superuser,
 * where RLS is skipped. `isolation.test.ts` scans the source for a statement that forgets it.
 *
 * The bound value is the tenant `withTenant` entered on this EntityManager: AuthData's tenant
 * for a member's request, or the job's own tenant for the dispatcher and delivery events —
 * never request input.
 */

/** The tenant uuid of the `withTenant` this EntityManager runs in; throws outside one. */
export function tid(em: EntityManager): string {
  const p = em.getFilterParams<TenantFilterArgs>(TENANT_FILTER) as TenantFilterArgs | undefined;
  if (!p?.tenantId) throw new NoTenantError();
  return fromPublicId("tenant", p.tenantId);
}
