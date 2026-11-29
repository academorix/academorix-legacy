import type { EntityManager, MikroORM } from "@mikro-orm/postgresql";

import { SCOPE_FILTER, TENANT_FILTER } from "../core/entity";
import { InvalidIdError, decodePublicId } from "../ids/public-id";
import { SYSTEM_SETTING } from "./rls";
import { confinedRole } from "./rls-role";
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
  tenantPrefix: string,
): Promise<string> {
  if (!tenantID) throw new NoTenantError();
  const uuid = decodePublicId(tenantPrefix, tenantID);
  if (!uuid) throw new InvalidIdError("tenant", tenantID, tenantPrefix);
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

/** Paths a scoped read is limited to: the active scope when set (it is inside a grant), else every grant. */
export function effectivePaths(ctx: ScopeContext): string[] {
  return ctx.activeScopePath ? [ctx.activeScopePath] : [...ctx.grantedPaths];
}

/**
 * `withTenant` / `withScope` bound to the product's tenant id prefix (`ten` in `ten_…`), so a
 * tenant id of any other kind is rejected before the transaction sets `app.tenant_id`.
 */
export function defineTenantContext(tenantPrefix: string) {
  function withTenant<T>(
    orm: MikroORM,
    ctx: TenantContext,
    fn: (em: EntityManager) => Promise<T>,
  ): Promise<T> {
    return fork(orm).transactional(async (em) => {
      await enterTenant(orm, em, ctx.tenantID, tenantPrefix);
      return fn(em);
    });
  }

  function withScope<T>(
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
      await enterTenant(orm, em, ctx.tenantID, tenantPrefix);
      const paths = effectivePaths(ctx);
      em.setFilterParams(SCOPE_FILTER, { paths });
      return fn(em, {
        paths,
        sql: (column = "scope_path", startIndex = 1) =>
          scopePredicate(paths, { column, startIndex }),
      });
    });
  }

  return { withTenant, withScope };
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
 * Work on rows that belong to no tenant (`tenant_id NULL`, tables created with
 * `tenantTableSql({ systemRows: true })`) — system workflow runs. Only the system-rows policy
 * admits them; tenant rows stay invisible. Callers are engine internals and operator-only
 * endpoints; never reachable from a tenant request.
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
    return fn(em);
  });
}
