---
paths:
  - "services/**"
---

# Tenancy and scope (architecture plan §4, §6A)

**Defence in depth — both layers, always.**

1. **Application layer.** Every query against a tenant-owned table runs inside `withTenant(ctx, db => …)` or `withScope(ctx, db => …)` from `packages/figentra/tenancy`. They open a transaction, run `SELECT set_config('app.tenant_id', $1, true)` from `AuthData` (never from request input), and — for `withScope` — append the scope-path containment predicate from `AuthData.grantedPaths`. Direct `orm.select()` in a handler is a lint failure.
2. **Database layer.** Every tenant-owned table has `tenant_id uuid NOT NULL`, `ENABLE ROW LEVEL SECURITY` **and** `FORCE ROW LEVEL SECURITY` (the Encore-provisioned role owns the table and would otherwise bypass RLS), and a policy on `current_setting('app.tenant_id', true)`. A forgotten filter returns zero rows, never another tenant's data. Migrations that backfill tenant tables set `app.bypass_rls` through the dedicated policy clause — decide this in the migration template, not on the first backfill.

**Scope tree.** `platform/tenancy` owns `scope_types` and `scopes` (ltree `path`). Product tables that _are_ a node (branch, team) use `scope_id uuid PRIMARY KEY` — the same identity, not a copy. Tables that _belong to_ a node carry `scope_id` + a denormalised `scope_path ltree` with a GiST index. `scopedTable()` in `packages/codegen` emits all of this; never hand-write it.

**Scope predicate.** Use the OR-expansion `(scope_path <@ $1::ltree OR scope_path <@ $2::ltree …)` — `scopePredicate()` in `@figentra/tenancy` emits it and its EXPLAIN test asserts BitmapOr over GiST index scans. **Measured (Postgres 16/18): both `scope_path <@ ANY($paths)` and `$paths::ltree[] @> scope_path` seq-scan** — GiST has no ScalarArrayOpExpr support and the ltree opclass has no array-on-the-left operator. Empty `grantedPaths` ⇒ `false`.

**Tenant context** is resolved once per request by identity's single `authHandler` (`services/figentra/identity/auth-handler.ts`): Better Auth session cookie, bearer session token, JWKS-verified JWT (no DB call) or API key → `AuthData` from `@figentra/contracts/auth` (`userID, personID, method, tenantID, tenantStatus, activeScopePath, grants[], grantedPaths[], permissions[], grantsVersion, platformOperator`). The tenant is the session's `active_tenant_id` (set only by `identity.switchTenant` after an `iam.memberships` check), the JWT's `activeTenantId` claim, or the API key's bound tenant; the grants part comes from `iam.resolve` and is cached per `(userID, tenantID)` for a short TTL with the `grantsVersion` recorded. Handlers read it with `currentAuth()` (`@figentra/tenancy/encore`, bound to Encore's `getAuthData()` in each `encore.service.ts`). It is never taken from body, query string, or client-supplied headers — the one client header the handler reads, `X-Scope-Path`, is validated against `grantedPaths` and dropped otherwise.

**Cross-tenant** access exists only in `platform/identity`'s person registry (Figentra ID lookup: ID + DOB, rate-limited per caller, `{ found }` and nothing else before a consent) and in explicitly privileged, audited platform-console endpoints. identity's own tables (Better Auth's account store, `persons`, `person_consents`) are global by design — no `tenant_id`, no RLS — and enforce the boundary in code (owner-or-operator, consents filtered on `AuthData.tenantID`); its `migrations.test.ts` pins that. `medical` has its own database; nothing joins to it.

**Creating a scope node** spans two databases (tenancy + product): create the node `provisioning` → create the extension row → mark `active`. A sweeper reconciles nodes stuck in `provisioning`.

**Tests.** Every service with tenant-owned tables ships an isolation test proving (a) tenant B gets zero rows / 404 for tenant A data on list/get/update/delete, and (b) a handler _without_ `withTenant()` returns zero rows (RLS fail-closed).
