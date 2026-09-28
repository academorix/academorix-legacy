import { RLS_STATE_SQL } from "@academorix/db";
import type { MikroORM } from "@mikro-orm/postgresql";

/*
 * Checks every service's migrations.test.ts runs against its migrated test database:
 *   - RLS: each tenant-owned table has RLS enabled AND forced, and a policy on app.tenant_id;
 *   - drift: the entity schemas and the SQL migrations describe the same columns.
 */

export interface RlsState {
  table: string;
  enabled: boolean;
  forced: boolean;
  has_policy: boolean;
  has_tenant_id: boolean;
}

export async function rlsState(orm: MikroORM): Promise<Map<string, RlsState>> {
  const rows = await orm.em.fork().getConnection().execute<RlsState[]>(RLS_STATE_SQL);
  return new Map(rows.map((r) => [r.table, r]));
}

/**
 * Column-level SQL the ORM would run to make the database match the entities (empty = no
 * drift). Indexes are owned by the SQL migrations (GiST, partial, RLS helpers) and ignored.
 */
export async function schemaDrift(orm: MikroORM): Promise<string> {
  const sql = await orm.schema.getUpdateSchemaSQL({ wrap: false, safe: true, dropTables: false });
  return sql
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l && !/^(create|drop|alter) (unique )?index\b/i.test(l))
    .filter((l) => !/^alter table .* (add|drop) constraint .*_(key|unique|fkey)\b/i.test(l))
    .join("\n");
}
