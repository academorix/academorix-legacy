import { p, raw, type EntityMetadata } from "@mikro-orm/core";

import type { IdPrefixes } from "../ids/public-id";
import { scopePredicate } from "../rls/scope-predicate";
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
  /** Public tenant id from AuthData. */
  tenantId: string;
}

export interface ScopeFilterArgs {
  /** AuthData.grantedPaths (already narrowed by a validated X-Scope-Path). */
  paths: readonly string[];
}

/** Which of the product's id kinds name the tenant and the scope node. */
export interface EntityIdKinds<T extends string, S extends string> {
  tenant: T;
  scope: S;
}

/**
 * Entity column builders bound to a product's prefix table: the public-id columns and the
 * tenant / scope columns, whose id kinds are the product's to name.
 */
export function defineEntityIds<
  P extends IdPrefixes,
  T extends keyof P & string,
  S extends keyof P & string,
>(prefixes: P, kinds: EntityIdKinds<T, S>) {
  type K = keyof P & string;
  const idType = <X extends K>(kind: X) => new PublicIdType(kind, prefixes[kind]!);

  /** UUIDv7 primary key exposed as a public id. */
  function publicIdPk<X extends K>(kind: X) {
    return p.type(idType(kind)).primary();
  }

  /** A uuid reference exposed as a public id (no FK across service databases). */
  function publicIdRef<X extends K>(kind: X) {
    return p.type(idType(kind));
  }

  function tenantColumns() {
    return {
      tenantId: p.type(idType(kinds.tenant)).fieldName("tenant_id"),
    };
  }

  function scopedColumns() {
    return {
      ...tenantColumns(),
      scopeId: p.type(idType(kinds.scope)).fieldName("scope_id"),
      scopePath: p.type(LtreeType).fieldName("scope_path"),
    };
  }

  return { publicIdPk, publicIdRef, tenantColumns, scopedColumns };
}

export function ltree() {
  return p.type(LtreeType);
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
