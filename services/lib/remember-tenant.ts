import { fromPublicId } from "@academorix/db";

/*
 * `known_tenants`: the global, ids-only table a service keeps of the academies it has seen, so
 * its daily jobs and its erasure handler can iterate them. Eight services wrote the insert out
 * by hand; this is the one copy. Ids only: no name, no person.
 *
 * `em` is anything that can run a statement: the entity manager of a `withTenant` callback, or a
 * fake in a test.
 */

export interface Executor {
  execute(sql: string, params?: unknown[]): Promise<unknown>;
}

export const REMEMBER_TENANT_SQL =
  "INSERT INTO known_tenants (tenant_id, first_seen_at) VALUES (?, now()) ON CONFLICT DO NOTHING";

export const REMEMBER_TENANT_ROOT_SQL = `INSERT INTO known_tenants (tenant_id, root_path, first_seen_at)
 VALUES (?::uuid, ?, now())
 ON CONFLICT (tenant_id) DO UPDATE
   SET root_path = COALESCE(known_tenants.root_path, EXCLUDED.root_path)`;

/** Records that this service has seen the academy (`ten_...`). Seen again: nothing changes. */
export async function rememberTenant(em: Executor, tenantId: string): Promise<void> {
  await em.execute(REMEMBER_TENANT_SQL, [fromPublicId("tenant", tenantId)]);
}

/**
 * The same, for a service whose `known_tenants` also keeps the academy's root scope path
 * (marketing). The path is filled once: a later call with another value keeps the first.
 */
export async function rememberTenantRoot(
  em: Executor,
  tenantId: string,
  rootPath: string | null,
): Promise<void> {
  await em.execute(REMEMBER_TENANT_ROOT_SQL, [fromPublicId("tenant", tenantId), rootPath]);
}
