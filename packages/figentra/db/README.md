# @academorix/db

Database helpers for an Encore backend. It holds the MikroORM configuration factory over the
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

The package names no product's id kinds. The id-aware helpers come from three factories a product
calls once with its own prefix map, in its own code: `definePublicIds(prefixes)` gives `toPublicId`,
`fromPublicId`, `tryFromPublicId` and `newPublicId`; `defineEntityIds(prefixes, { tenant, scope })`
gives `publicIdPk`, `publicIdRef`, `tenantColumns` and `scopedColumns`; and
`defineTenantContext(tenantPrefix)` gives `withTenant` and `withScope`. In this repository that
binding is `services/lib/db.ts`, which also re-exports this package, so services import everything
from there. `@academorix/db/core` is the same surface as the root.

Tenant and scope values come from `AuthData`, never from request input. The package does not read a
request.

## Test

```bash
pnpm --filter @academorix/db test
```

`src/db.test.ts` checks the helpers and the generated SQL. Isolation tests for each service live in
the service, not here.
