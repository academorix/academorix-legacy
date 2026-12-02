# @academorix/db

Database helpers for the Academorix backend. It holds the MikroORM configuration factory over the
Encore `SQLDatabase` connection (`createOrmConfig`, `serviceOrm`), UUIDv7 keys and prefixed public ids,
the tenant and scope entity columns and filters, the two-layer isolation helpers `withTenant`,
`withScope` and `withGlobal` (a transaction plus `set_config('app.tenant_id', …)` plus the scope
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
| Context     | `withTenant`, `withScope`, `withGlobal`, `effectivePaths`, `NoTenantError`                                |
| Scope       | `scopePredicate`, `isLtreePath`, `assertLtreePath`                                                        |
| RLS         | `tenantTableSql`, `appendOnlySql`, `tenantPolicyExpression`, `TENANT_SETTING`, `RLS_STATE_SQL`             |
| Pagination  | `encodeCursor`, `decodeCursor`, `pageLimit`                                                               |
| Raw SQL     | `pgArrayLiteral`, `pgIntArrayLiteral`, `PgArrayLiteral`, `arrayParamGuard`, `assertNoArrayParams`, `ArrayParamError` |

The id-aware helpers above are bound to Academorix's `ID_PREFIX` in `src/core/rls/binding.ts`, the only
file that imports `@academorix/domain`. `@academorix/db/core` is the product-free surface: the same
helpers minus that binding, plus the factories a product calls with its own prefix map —
`definePublicIds(prefixes)` (public ids), `defineEntityIds(prefixes, { tenant, scope })` (id, tenant
and scope columns) and `defineTenantContext(tenantPrefix)` (`withTenant`, `withScope`).

A list bound into raw SQL (`em.execute`) is ONE parameter, `pgArrayLiteral(xs)` cast with
`?::<type>[]` (`pgIntArrayLiteral` for `?::int[]`): MikroORM writes a JS array parameter as a comma
list (`'a', 'b'`), which `ANY(?::text[])` refuses (22P02 for one element, 42601 for more). The literal
quotes and escapes every element. Under Vitest or with `NODE_ENV` `test` / `development`, `serviceOrm`
installs `arrayParamGuard` as the ORM's `onQuery` hook, so a JS array bound anywhere but `IN (?)` or
`VALUES (?)` throws `ArrayParamError` before the query is sent (`guardArrayParams` overrides it). The
`check queries` guard fails a services file that defines its own array literal builder (ACA-3001).

Tenant and scope values come from `AuthData`, never from request input. The package does not read a
request.

## Test

```bash
pnpm --filter @academorix/db test
```

`src/db.test.ts` checks the helpers and the generated SQL. Isolation tests for each service live in
the service, not here.
