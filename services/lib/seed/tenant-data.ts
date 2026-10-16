import { fromPublicId, RLS_STATE_SQL, withGlobal, withTenant } from "@academorix/db";
import type { MikroORM } from "@mikro-orm/postgresql";
import { appMeta } from "encore.dev";
import { APIError } from "encore.dev/api";

import { seedAllowed } from "./policy";

/*
 * Demo-world bookkeeping every service runs on its OWN database, through its own internal
 * (`expose: false`) endpoints in `<service>/demo-data.ts`:
 *
 *   countTenantRows  — rows per tenant-owned table for the given demo tenants (the seed coverage
 *                      check, services/lib/seed/coverage.test.ts). Counts only, never content.
 *   purgeTenantRows  — one tenant's rows, for the full wipe (`purgeAll`, ./purge-all.ts).
 *
 * Both run inside `withTenant` (RLS stays ENABLE + FORCE; the policy limits every statement to
 * that tenant) and only where the seed policy allows demo data (never production).
 *
 * "Tenant-owned" = RLS enabled with a policy on app.tenant_id and a tenant_id column, read from
 * the catalog with the same query each service's migrations.test.ts uses (RLS_STATE_SQL), so a
 * new table is covered without editing a list.
 *
 * Restricted tables (a RESTRICTIVE policy on a second setting — safety's safeguarding cases,
 * medical's clinical notes) are invisible without that setting; a service passes the setting
 * names so the count and the purge see them. Only these two internal, demo-only paths do that.
 *
 * Append-only tables (ledger, audit, signatures, consents, access log …) refuse DELETE by
 * trigger, by design; the purge leaves them (and rows they reference) under the retired tenant
 * id, where no session can reach them once the tenant is gone. The result names them.
 */

/**
 * Tables whose rows moved into the Settings Service (spec 049, task 9). Each is read once per
 * academy (the first read copies its row and deletes it), so the demo world never fills them
 * and the coverage count leaves them out; they stay in the purge, which deletes whatever an
 * environment still holds. Drop the table (a new migration) once every environment is empty,
 * then remove it from this list.
 */
export const RETIRED_SETTINGS_TABLES: ReadonlySet<string> = new Set([
  "academy_defaults",
  "calendar_prefs",
  "calendar_settings",
  "commerce_settings",
  "desk_settings",
  "dev_settings",
  "facility_settings",
  "finance_settings",
  "marketing_settings",
  "provider_credentials",
  "safety_settings",
  "scope_settings",
]);

/** Refuses (as not_found) when this environment may not hold the demo world. */
export function assertDemoSeedAllowed(): void {
  if (!seedAllowed(appMeta().environment, "demo")) throw APIError.notFound("not found");
}

export interface DemoDataOptions {
  /** Settings a RESTRICTIVE policy in this service keys on (set to 'on' for the transaction). */
  restrictedSettings?: readonly string[];
}

export interface TableRowCount {
  table: string;
  rows: number;
}

export interface DemoCoverageRequest {
  /** Public tenant ids (`ten_…`) of the demo world. */
  tenantIds: string[];
}

export interface DemoCoverageResponse {
  service: string;
  tables: TableRowCount[];
}

interface RlsRow {
  table: string;
  enabled: boolean;
  forced: boolean;
  has_policy: boolean;
  has_tenant_id: boolean;
}

const IDENT = /^[a-z_][a-z0-9_]*$/;
const SETTING = /^app\.[a-z_]+$/;

function quoted(name: string): string {
  if (!IDENT.test(name)) throw new Error(`demo data: unexpected table name "${name}"`);
  return `"${name}"`;
}

/** The service's tenant-owned tables (RLS enabled + a tenant policy + a tenant_id column). */
export async function tenantOwnedTables(orm: MikroORM): Promise<string[]> {
  const rows = await orm.em.fork().getConnection().execute<RlsRow[]>(RLS_STATE_SQL);
  return rows
    .filter((r) => r.enabled && r.has_policy && r.has_tenant_id)
    .map((r) => r.table)
    .sort();
}

async function allTables(orm: MikroORM): Promise<string[]> {
  const rows = await orm.em.fork().getConnection().execute<RlsRow[]>(RLS_STATE_SQL);
  return rows.map((r) => r.table);
}

async function enterRestricted(
  em: { execute: (sql: string, params?: unknown[]) => Promise<unknown> },
  opts: DemoDataOptions,
): Promise<void> {
  for (const s of opts.restrictedSettings ?? []) {
    if (!SETTING.test(s)) throw new Error(`demo data: unexpected setting "${s}"`);
    await em.execute(`SELECT set_config('${s}', 'on', true)`);
  }
}

/** Rows per tenant-owned table, summed over `tenantIds`. */
export async function countTenantRows(
  orm: MikroORM,
  tenantIds: readonly string[],
  opts: DemoDataOptions = {},
): Promise<TableRowCount[]> {
  const tables = (await tenantOwnedTables(orm)).filter((t) => !RETIRED_SETTINGS_TABLES.has(t));
  const totals = new Map(tables.map((t) => [t, 0]));
  for (const tenantID of tenantIds) {
    fromPublicId("tenant", tenantID);
    await withTenant(orm, { tenantID }, async (em) => {
      await enterRestricted(em, opts);
      for (const t of tables) {
        const r = await em.execute<{ n: string }[]>(`SELECT count(*)::text AS n FROM ${quoted(t)}`);
        totals.set(t, (totals.get(t) ?? 0) + Number(r[0]?.n ?? 0));
      }
    });
  }
  return tables.map((table) => ({ table, rows: totals.get(table) ?? 0 }));
}

/**
 * Delete one tenant's rows from every tenant-owned table, children before parents: each pass
 * tries every remaining table under a savepoint, and a table blocked by a foreign key is tried
 * again in the next pass. Stops when a pass deletes nothing new; what is left is `retained`.
 * Also forgets the tenant in this service's global `known_tenants` (ids only), when it has one.
 */
export async function purgeTenantRows(
  orm: MikroORM,
  tenantId: string,
  opts: DemoDataOptions = {},
): Promise<{ deleted: number; retained: string[] }> {
  const uuid = fromPublicId("tenant", tenantId);
  const tables = await tenantOwnedTables(orm);
  const result = await withTenant(orm, { tenantID: tenantId }, async (em) => {
    await enterRestricted(em, opts);
    let remaining = [...tables];
    let deleted = 0;
    for (let pass = 0; remaining.length > 0 && pass <= tables.length; pass++) {
      const next: string[] = [];
      for (const t of remaining) {
        await em.execute("SAVEPOINT demo_purge");
        try {
          const r = await em.execute<{ affectedRows?: number }>(
            `DELETE FROM ${quoted(t)}`,
            [],
            "run",
          );
          deleted += r.affectedRows ?? 0;
          await em.execute("RELEASE SAVEPOINT demo_purge");
        } catch {
          await em.execute("ROLLBACK TO SAVEPOINT demo_purge");
          next.push(t);
        }
      }
      if (next.length === remaining.length) break;
      remaining = next;
    }
    return { deleted, retained: remaining };
  });
  if ((await allTables(orm)).includes("known_tenants")) {
    const r = await withGlobal(orm, (em) =>
      em.execute<{ affectedRows?: number }>(
        "DELETE FROM known_tenants WHERE tenant_id = ?::uuid",
        [uuid],
        "run",
      ),
    );
    result.deleted += r.affectedRows ?? 0;
  }
  return result;
}

/**
 * Delete ONE tenant's rows from every tenant-owned table — the App Store review academy's
 * refresh (purge-all.ts `purgeReviewTenantRows`), the only purge production runs.
 *
 * Unlike `purgeTenantRows`, every statement carries an explicit `WHERE tenant_id = $1` as well as
 * running inside `withTenant` (two layers): a database role that bypasses RLS (Encore's build /
 * admin role) still deletes nothing outside this tenant. Children before parents, retried per
 * pass like `purgeTenantRows`; append-only tables refuse and are reported as `retained`.
 */
export async function purgeOneTenantRows(
  orm: MikroORM,
  tenantId: string,
  opts: DemoDataOptions = {},
): Promise<{ deleted: number; retained: string[] }> {
  const uuid = fromPublicId("tenant", tenantId);
  const tables = await tenantOwnedTables(orm);
  const result = await withTenant(orm, { tenantID: tenantId }, async (em) => {
    await enterRestricted(em, opts);
    let remaining = [...tables];
    let deleted = 0;
    for (let pass = 0; remaining.length > 0 && pass <= tables.length; pass++) {
      const next: string[] = [];
      for (const t of remaining) {
        await em.execute("SAVEPOINT review_purge");
        try {
          const r = await em.execute<{ affectedRows?: number }>(
            `DELETE FROM ${quoted(t)} WHERE tenant_id = ?::uuid`,
            [uuid],
            "run",
          );
          deleted += r.affectedRows ?? 0;
          await em.execute("RELEASE SAVEPOINT review_purge");
        } catch {
          await em.execute("ROLLBACK TO SAVEPOINT review_purge");
          next.push(t);
        }
      }
      if (next.length === remaining.length) break;
      remaining = next;
    }
    return { deleted, retained: remaining };
  });
  if ((await allTables(orm)).includes("known_tenants")) {
    const r = await withGlobal(orm, (em) =>
      em.execute<{ affectedRows?: number }>(
        "DELETE FROM known_tenants WHERE tenant_id = ?::uuid",
        [uuid],
        "run",
      ),
    );
    result.deleted += r.affectedRows ?? 0;
  }
  return result;
}
