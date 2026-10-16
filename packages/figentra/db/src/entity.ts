import type { IdKind } from "@academorix/domain";
import { p, raw, type EntityMetadata } from "@mikro-orm/core";

import { scopePredicate } from "./scope-predicate";
import { LtreeType, PublicIdType } from "./types";

/*
 * Building blocks for entity schemas (`defineEntity`, no decorators, no reflect-metadata).
 *
 *   id: publicIdPk("athlete")          uuid PK the entity sees as `ath_…` (UUIDv7, app-generated)
 *   ...tenantColumns()                 tenant_id uuid NOT NULL          (tenant-owned tables)
 *   ...scopedColumns()                 + scope_id uuid, scope_path ltree (tables that belong to a node)
 *   filters: tenantFilters()           the ORM-level tenant guard (third layer, after RLS + withTenant)
 *   filters: scopedFilters()           + the scope guard, active inside withScope
 *
 * A table that IS a scope node uses its own `id` as the scope id and carries `path`.
 */

type FilterDef = EntityMetadata["filters"][string];

export const TENANT_FILTER = "tenant";
export const SCOPE_FILTER = "scope";

export interface TenantFilterArgs {
  /** Public tenant id from AuthData; null inside `withSystem` (system rows only). */
  tenantId: string | null;
}

export interface ScopeFilterArgs {
  /** AuthData.grantedPaths (already narrowed by a validated X-Scope-Path). */
  paths: readonly string[];
}

/** UUIDv7 primary key exposed as a public id. */
export function publicIdPk<K extends IdKind>(kind: K) {
  return p.type(new PublicIdType(kind)).primary();
}

/** A uuid reference exposed as a public id (no FK across service databases). */
export function publicIdRef<K extends IdKind>(kind: K) {
  return p.type(new PublicIdType(kind));
}

export function ltree() {
  return p.type(LtreeType);
}

export function tenantColumns() {
  return {
    tenantId: p.type(new PublicIdType("tenant")).fieldName("tenant_id"),
  };
}

export function scopedColumns() {
  return {
    ...tenantColumns(),
    scopeId: p.type(new PublicIdType("scope")).fieldName("scope_id"),
    scopePath: p.type(LtreeType).fieldName("scope_path"),
  };
}

/**
 * Tenant guard. Default-on with required arguments: a query on a tenant-owned entity outside
 * `withTenant` throws ("No arguments provided for filter 'tenant'") instead of running.
 */
export function tenantFilters(): Record<string, FilterDef> {
  return {
    [TENANT_FILTER]: {
      name: TENANT_FILTER,
      default: true,
      cond: (args: TenantFilterArgs) => ({ tenantId: args.tenantId }),
    },
  };
}

/** Tenant guard + scope guard. The scope guard adds nothing until `withScope` sets its paths. */
export function scopedFilters(column = "scope_path"): Record<string, FilterDef> {
  return {
    ...tenantFilters(),
    [SCOPE_FILTER]: {
      name: SCOPE_FILTER,
      default: true,
      args: false,
      cond: (args?: ScopeFilterArgs) => {
        if (!args) return {};
        return scopeCondition(args.paths, column);
      },
    },
  };
}

/** The scope predicate as a MikroORM where-fragment (alias-qualified). */
export function scopeCondition(paths: readonly string[], column = "scope_path") {
  const pred = scopePredicate(paths, { column: "__col__", placeholders: "knex" });
  if (pred.sql === "false") return { [raw("false")]: [] } as Record<string, unknown>;
  // MikroORM passes an alias placeholder (`[::alias::]`) that it substitutes later.
  const key = raw(
    (alias: string) => pred.sql.replaceAll("__col__", alias ? `${alias}.${column}` : column),
    pred.params,
  );
  return { [key]: [] } as Record<string, unknown>;
}
