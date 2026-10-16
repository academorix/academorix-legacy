import type { EntityManager, MikroORM } from "@mikro-orm/postgresql";

import { SCOPE_FILTER, TENANT_FILTER } from "./entity";
import { fromPublicId } from "./public-id";
import { confinedRole } from "./rls-role";
import { SYSTEM_SETTING } from "./rls";
import { scopePredicate } from "./scope-predicate";

/*
 * The application half of tenant isolation. Every query against a tenant-owned table runs
 * inside one of these; the database half is RLS (ENABLE + FORCE) keyed on the same setting.
 *
 *   withTenant(orm, ctx, em => …)   fork → transaction → set_config('app.tenant_id', …, true)
 *                                   → tenant filter params. RLS and the filter both apply.
 *   withScope(orm, ctx, em => …)    withTenant + the scope filter over ctx.grantedPaths
 *                                   (OR-expanded ltree containment; empty ⇒ nothing).
 *   withSystem(orm, em => …)        no tenant; system rows (`tenant_id NULL`) of tables built
 *                                   with `systemRows: true`, and nothing else (ADR 0026).
 *   fanOutPerTenant(orm, ids, fn)   one withTenant transaction per tenant, for a system run
 *                                   that touches tenant data.
 *
 * `ctx` is AuthData. Tenant and scope never come from request input.
 */

export interface TenantContext {
  /** Public tenant id (`ten_…`) from AuthData; null when the session has not entered one. */
  tenantID: string | null;
}

export interface ScopeContext extends TenantContext {
  /** ltree paths the caller holds grants on (AuthData.grantedPaths). */
  grantedPaths: readonly string[];
  /** The active scope view filter, already validated against grantedPaths. */
  activeScopePath?: string | null;
}

export class NoTenantError extends Error {
  constructor() {
    super("No active tenant on this session");
    this.name = "NoTenantError";
  }
}

/*
 * Forks never resolve an ambient transaction context (`disableContextResolution`): the fork is
 * always of this ORM's own root EntityManager, never of whatever transaction the caller (maybe
 * another service, in-process) has open. When the platform role bypasses RLS, the transaction
 * also re-asserts the confined role (see rls-role.ts) — transaction-local, like the tenant.
 */
function fork(orm: MikroORM): EntityManager {
  return orm.em.fork({ clear: true, disableContextResolution: true });
}

async function enterTenant(
  orm: MikroORM,
  em: EntityManager,
  tenantID: string | null,
): Promise<string> {
  if (!tenantID) throw new NoTenantError();
  const uuid = fromPublicId("tenant", tenantID);
  const role = confinedRole(orm);
  if (role)
    await em.execute("select set_config('role', ?, true), set_config('app.tenant_id', ?, true)", [
      role,
      uuid,
    ]);
  else await em.execute("select set_config('app.tenant_id', ?, true)", [uuid]);
  em.setFilterParams(TENANT_FILTER, { tenantId: tenantID });
  return uuid;
}

export function withTenant<T>(
  orm: MikroORM,
  ctx: TenantContext,
  fn: (em: EntityManager) => Promise<T>,
): Promise<T> {
  return fork(orm).transactional(async (em) => {
    await enterTenant(orm, em, ctx.tenantID);
    return fn(em);
  });
}

/** Paths a scoped read is limited to: the active scope when set (it is inside a grant), else every grant. */
export function effectivePaths(ctx: ScopeContext): string[] {
  return ctx.activeScopePath ? [ctx.activeScopePath] : [...ctx.grantedPaths];
}

export function withScope<T>(
  orm: MikroORM,
  ctx: ScopeContext,
  fn: (
    em: EntityManager,
    scope: {
      paths: string[];
      sql: (column?: string, startIndex?: number) => { sql: string; params: string[] };
    },
  ) => Promise<T>,
): Promise<T> {
  return fork(orm).transactional(async (em) => {
    await enterTenant(orm, em, ctx.tenantID);
    const paths = effectivePaths(ctx);
    em.setFilterParams(SCOPE_FILTER, { paths });
    return fn(em, {
      paths,
      sql: (column = "scope_path", startIndex = 1) => scopePredicate(paths, { column, startIndex }),
    });
  });
}

/**
 * Work on tables that are global by design (identity's account store, the tenants registry
 * before a tenant exists). No tenant is set, so a tenant-owned table answers zero rows.
 */
export function withGlobal<T>(orm: MikroORM, fn: (em: EntityManager) => Promise<T>): Promise<T> {
  return fork(orm).transactional(async (em) => {
    const role = confinedRole(orm);
    if (role) await em.execute("select set_config('role', ?, true)", [role]);
    return fn(em);
  });
}

/**
 * Work on system rows: rows with `tenant_id NULL` in tables whose migration used
 * `tenantTableSql({ systemRows: true })` — a platform workflow run, a cron's bookkeeping.
 * Sets `app.system_rows = 'on'` for this transaction only and no tenant, so RLS admits the
 * system rows and no academy's row. The ORM tenant filter is pointed at `tenant_id IS NULL`,
 * so entity queries on such a table read and write system rows only.
 *
 * Who may reach this is code-enforced by the caller: platform code (crons, the workflow
 * engine) and operator-only endpoints (`withSystemForOperator` in services/lib). It is never
 * the migration bypass and never takes input from a request.
 */
export function withSystem<T>(orm: MikroORM, fn: (em: EntityManager) => Promise<T>): Promise<T> {
  return fork(orm).transactional(async (em) => {
    const role = confinedRole(orm);
    if (role)
      await em.execute("select set_config('role', ?, true), set_config(?, 'on', true)", [
        role,
        SYSTEM_SETTING,
      ]);
    else await em.execute("select set_config(?, 'on', true)", [SYSTEM_SETTING]);
    em.setFilterParams(TENANT_FILTER, { tenantId: null });
    return fn(em);
  });
}

export type FanOutResult<T> =
  | { tenantID: string; ok: true; value: T }
  | { tenantID: string; ok: false; error: unknown };

export interface FanOutOptions {
  /** Tenants worked on at once (default 1: one after another). */
  concurrency?: number;
}

/**
 * A system run's step that touches tenant data: `fn` runs once per tenant, each in its own
 * `withTenant` transaction (RLS, the tenant filter and the confined role, exactly as a
 * request for that tenant). One tenant's failure rolls back that tenant only; the others
 * still run, and the result lists every tenant's outcome in input order. Duplicate ids run
 * once; a malformed id fails before anything runs.
 *
 * The tenant ids come from the caller's own records (the tenants registry, a global index) —
 * never from a request.
 */
export async function fanOutPerTenant<T>(
  orm: MikroORM,
  tenantIDs: readonly string[],
  fn: (em: EntityManager, tenantID: string) => Promise<T>,
  opts: FanOutOptions = {},
): Promise<FanOutResult<T>[]> {
  const ids = [...new Set(tenantIDs)];
  for (const id of ids) fromPublicId("tenant", id);
  const concurrency = Math.max(1, Math.floor(opts.concurrency ?? 1));
  const out: FanOutResult<T>[] = Array.from({ length: ids.length });
  let next = 0;
  const worker = async (): Promise<void> => {
    while (next < ids.length) {
      const i = next++;
      const tenantID = ids[i] as string;
      try {
        const value = await withTenant(orm, { tenantID }, (em) => fn(em, tenantID));
        out[i] = { tenantID, ok: true, value };
      } catch (error) {
        out[i] = { tenantID, ok: false, error };
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, ids.length) }, worker));
  return out;
}
