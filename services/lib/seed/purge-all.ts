import { RLS_STATE_SQL, withGlobal } from "@academorix/db";
import type { EntityManager, MikroORM } from "@mikro-orm/postgresql";
import { appMeta } from "encore.dev";
import { APIError } from "encore.dev/api";

import { resetAllowed, type SeedEnvironment } from "./policy";
import { purgeTenantRows, type DemoDataOptions } from "./tenant-data";

/*
 * The FULL wipe behind `POST /ops/reset-demo` (owner decision 2026-10-04): every row of every
 * app table in one service's own database — tenant-owned and global tables alike, real sign-ups
 * included (identity: Better Auth's users, sessions, accounts, keys) — so the demo world loads
 * into an empty database and every non-production environment ends up identical. Schema and
 * migrations stay.
 *
 * Each service runs it on its own database through its private `purgeAll` endpoint
 * (`<service>/demo-purge.ts`), orchestrated by tenancy/demo-run.ts, which passes every tenant id
 * tenancy knows. Production is refused here, in code, whatever the caller.
 *
 * It deletes with the service's ordinary privileges and never bypasses RLS: the service role is
 * neither owner nor allowed to TRUNCATE (FORCE stays meaningful), so tenant-owned tables are
 * emptied tenant by tenant inside `withTenant` (purgeTenantRows), then the global tables
 * (`known_tenants`, registries, Better Auth's) directly. Children before parents: a table a
 * foreign key still blocks is retried in the next pass. Append-only tables (ledger, audit,
 * signatures, consents, access log …) refuse DELETE by trigger, by design: their rows stay under
 * tenant ids that no longer exist, unreachable by any session, and are reported as `retained`.
 */

/** Refuses (as not_found) a wipe this environment must never run — production, always. */
export function assertResetAllowed(env: SeedEnvironment = appMeta().environment): void {
  if (!resetAllowed(env)) throw APIError.notFound("not found");
}

export interface PurgeAllRequest {
  /** Every tenant id (`ten_…`) the platform knows (tenancy's registry). */
  tenantIds: string[];
}

export interface PurgeAllResponse {
  service: string;
  /** Rows deleted. */
  deleted: number;
  /** Tables left with rows: append-only by design, or referenced by an append-only row. */
  retained: string[];
}

interface RlsRow {
  table: string;
  enabled: boolean;
}

const IDENT = /^[A-Za-z_][A-Za-z0-9_]*$/;

async function deleteAll(em: EntityManager, tables: readonly string[]) {
  let remaining = [...tables];
  let deleted = 0;
  for (let pass = 0; remaining.length > 0 && pass <= tables.length; pass++) {
    const next: string[] = [];
    for (const t of remaining) {
      if (!IDENT.test(t)) throw new Error(`purge: unexpected table name "${t}"`);
      await em.execute("SAVEPOINT purge_all");
      try {
        const r = await em.execute<{ affectedRows?: number }>(`DELETE FROM "${t}"`, [], "run");
        deleted += r.affectedRows ?? 0;
        await em.execute("RELEASE SAVEPOINT purge_all");
      } catch {
        await em.execute("ROLLBACK TO SAVEPOINT purge_all");
        next.push(t);
      }
    }
    if (next.length === remaining.length) break;
    remaining = next;
  }
  return { deleted, retained: remaining };
}

export async function purgeAllRows(
  service: string,
  orm: MikroORM,
  req: PurgeAllRequest,
  opts: DemoDataOptions = {},
  env: SeedEnvironment = appMeta().environment,
): Promise<PurgeAllResponse> {
  assertResetAllowed(env);
  const out: PurgeAllResponse = { service, deleted: 0, retained: [] };
  const retained = new Set<string>();
  for (const tenantId of req.tenantIds) {
    const r = await purgeTenantRows(orm, tenantId, opts);
    out.deleted += r.deleted;
    for (const t of r.retained) retained.add(t);
  }
  const state = await orm.em.fork().getConnection().execute<RlsRow[]>(RLS_STATE_SQL);
  const globals = state.filter((r) => !r.enabled).map((r) => r.table);
  const g = await withGlobal(orm, (em) => deleteAll(em, globals));
  out.deleted += g.deleted;
  for (const t of g.retained) retained.add(t);
  out.retained = [...retained].sort();
  return out;
}
