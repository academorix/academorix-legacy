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
  /** The table also admits system rows (`tenant_id NULL`) inside `withSystem` (ADR 0027). */
  has_system_policy: boolean;
  has_tenant_id: boolean;
}

export async function rlsState(orm: MikroORM): Promise<Map<string, RlsState>> {
  const rows = await orm.em.fork().getConnection().execute<RlsState[]>(RLS_STATE_SQL);
  return new Map(rows.map((r) => [r.table, r]));
}

/**
 * Column-level SQL the ORM would run to make the database match the entities (empty = no
 * drift). Indexes and constraints (keys, foreign keys, CHECKs) are owned by the SQL migrations
 * and ignored. CHECKs in particular: Postgres only reports a table's CHECK constraints through
 * information_schema to roles that own the table, so whether the ORM "sees" them depended on
 * the connection role (invisible to Encore's local service role, visible to a superuser test
 * cluster — which then proposed dropping every migration-declared CHECK).
 */
export async function schemaDrift(orm: MikroORM): Promise<string> {
  const sql = await orm.schema.getUpdateSchemaSQL({ wrap: false, safe: true, dropTables: false });
  return sql
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l && !/^(create|drop|alter) (unique )?index\b/i.test(l))
    .filter((l) => !/^alter table .* (add|drop) constraint\b/i.test(l))
    .join("\n");
}
