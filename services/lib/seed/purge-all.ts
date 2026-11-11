import { RLS_STATE_SQL, withGlobal } from "@academorix/db";
import type { EntityManager, MikroORM } from "@mikro-orm/postgresql";
import { appMeta } from "encore.dev";

import { coded } from "../errors";

import { resetAllowed, reviewSeedAllowed, type SeedEnvironment } from "./policy";
import { REVIEW_TENANT } from "./review-world";
import { purgeOneTenantRows, purgeTenantRows, type DemoDataOptions } from "./tenant-data";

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
  if (!resetAllowed(env)) throw coded.notFound("seed_not_available", "not found");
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
  const keep = new Set(opts.keepGlobal);
  const globals = state.filter((r) => !r.enabled && !keep.has(r.table)).map((r) => r.table);
  const g = await withGlobal(orm, (em) => deleteAll(em, globals));
  out.deleted += g.deleted;
  for (const t of g.retained) retained.add(t);
  out.retained = [...retained].sort();
  return out;
}

// --- the App Store review academy's refresh (the one purge production runs) ---------------------

export interface PurgeReviewTenantRequest {
  /** The review academy's tenant id (`ten_…`). */
  tenantId: string;
  /** Must be the review academy's slug: asserted before any statement runs. */
  slug: string;
}

/**
 * Delete the review academy's rows from this service's tenant-owned tables — that one tenant
 * only, an explicit tenant predicate on every statement (`purgeOneTenantRows`); global tables
 * are never touched (except this tenant's `known_tenants` row). Refused (not_found) where the
 * review academy may not live, and for any slug but the review academy's.
 */
export async function purgeReviewTenantRows(
  service: string,
  orm: MikroORM,
  req: PurgeReviewTenantRequest,
  opts: DemoDataOptions = {},
  env: SeedEnvironment = appMeta().environment,
): Promise<PurgeAllResponse> {
  if (!reviewSeedAllowed(env)) throw coded.notFound("seed_not_available", "not found");
  if (req.slug !== REVIEW_TENANT.slug)
    throw coded.failedPrecondition(
      "seed_review_purge_only",
      "only the review academy may be purged this way",
    );
  const r = await purgeOneTenantRows(orm, req.tenantId, opts);
  return { service, deleted: r.deleted, retained: [...r.retained].sort() };
}
