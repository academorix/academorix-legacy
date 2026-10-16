# @academorix/db

Database helpers for the Academorix backend. It holds the MikroORM configuration factory over the
Encore `SQLDatabase` connection (`createOrmConfig`, `serviceOrm`), UUIDv7 keys and prefixed public ids,
the tenant and scope entity columns and filters, the two-layer isolation helpers `withTenant`,
`withScope`, `withGlobal` and `withSystem` (plus `fanOutPerTenant`) (a transaction plus `set_config('app.tenant_id', …)` plus the scope
predicate), `scopePredicate()` for `ltree` paths, the row-level-security migration templates, and
cursor pagination. The application half of tenant isolation runs in these helpers. The database half
is RLS with `ENABLE` and `FORCE`, which the migration templates emit.

## Public surface

Everything is exported from the root `@academorix/db`:

| Area        | Exports                                                                                                   |
| ----------- | --------------------------------------------------------------------------------------------------------- |
| Ids         | `uuidv7`, `isUuid`, `uuidv7Time`, `toPublicId`, `fromPublicId`, `tryFromPublicId`, `newPublicId`, `InvalidIdError` |
| ORM         | `createOrmConfig`, `serviceOrm`, `confinedRole`, `DEFAULT_RLS_ROLE`                                        |
| Entities    | `publicIdPk`, `publicIdRef`, `ltree`, `tenantColumns`, `scopedColumns`, tenant and scope filters           |
| Context     | `withTenant`, `withScope`, `withGlobal`, `withSystem`, `fanOutPerTenant`, `effectivePaths`, `NoTenantError` |
| Scope       | `scopePredicate`, `isLtreePath`, `assertLtreePath`                                                        |
| RLS         | `tenantTableSql`, `appendOnlySql`, `tenantPolicyExpression`, `systemRowsPolicyExpression`, `TENANT_SETTING`, `SYSTEM_SETTING`, `RLS_STATE_SQL` |
| Pagination  | `encodeCursor`, `decodeCursor`, `pageLimit`                                                               |

Tenant and scope values come from `AuthData`, never from request input. The package does not read a
request.

## System rows (ADR 0026)

A table built with `tenantTableSql({ table, systemRows: true })` (nullable `tenant_id`) also holds rows that belong
to no academy — tenant-less workflow runs. They are visible only inside `withSystem`, which sets
`app.system_rows = 'on'` for its transaction and no tenant; there, no academy's row is visible. A system job that
needs tenant data calls `fanOutPerTenant(orm, tenantIds, fn)`: one `withTenant` transaction per tenant, failures
isolated per tenant. Requests reach `withSystem` only through `withSystemForOperator` in
`services/lib/system-access.ts` (operator + second factor).

## Test

```bash
pnpm --filter @academorix/db test
```

`src/db.test.ts` checks the helpers and the generated SQL. Isolation tests for each service live in
the service, not here.
