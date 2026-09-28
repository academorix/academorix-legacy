import type { EntityManager, MikroORM } from "@mikro-orm/postgresql";

import { SCOPE_FILTER, TENANT_FILTER } from "./entity";
import { fromPublicId } from "./public-id";
import { scopePredicate } from "./scope-predicate";

/*
 * The application half of tenant isolation. Every query against a tenant-owned table runs
 * inside one of these; the database half is RLS (ENABLE + FORCE) keyed on the same setting.
 *
 *   withTenant(orm, ctx, em => …)   fork → transaction → set_config('app.tenant_id', …, true)
 *                                   → tenant filter params. RLS and the filter both apply.
 *   withScope(orm, ctx, em => …)    withTenant + the scope filter over ctx.grantedPaths
 *                                   (OR-expanded ltree containment; empty ⇒ nothing).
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

async function enterTenant(em: EntityManager, tenantID: string | null): Promise<string> {
  if (!tenantID) throw new NoTenantError();
  const uuid = fromPublicId("tenant", tenantID);
  await em.execute("select set_config('app.tenant_id', ?, true)", [uuid]);
  em.setFilterParams(TENANT_FILTER, { tenantId: tenantID });
  return uuid;
}

export function withTenant<T>(
  orm: MikroORM,
  ctx: TenantContext,
  fn: (em: EntityManager) => Promise<T>,
): Promise<T> {
  return orm.em.fork({ clear: true }).transactional(async (em) => {
    await enterTenant(em, ctx.tenantID);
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
  return orm.em.fork({ clear: true }).transactional(async (em) => {
    await enterTenant(em, ctx.tenantID);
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
  return orm.em.fork({ clear: true }).transactional(async (em) => {
    return fn(em);
  });
}
