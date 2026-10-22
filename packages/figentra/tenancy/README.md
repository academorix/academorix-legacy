# @academorix/tenancy

The tenant context for every Academorix app. `TenantProvider` holds the active tenant, the tenant's
scope tree and the active scope, and the hooks read them: `useTenant`, `useActiveScope`,
`useScopeLabel`, `useScopeLevels` and `useCan`. The model is built from the session snapshot. The
active scope is a view filter: `resolveActiveScope` accepts only a node inside the caller's grants, and
the server checks it again. The tenant comes from the session, never from the client. Level names come
from the tenant's own labels, so the code never hard-codes an academy name, a level word or a scope id.

## Public surface

| Entry                        | What it gives                                                                                               |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `@academorix/tenancy`        | `TenantProvider`, `useTenant`, `useActiveScope`, `useScopeLabel`, `useScopeLevels`, `useCan`, `buildTenancyModel`, `resolveActiveScope`, `scopeOptionsFor`, `roleCheck` |
| `@academorix/tenancy/web`    | `TenantSwitcher` and `ScopeSwitcher` for the console (React DOM)                                            |
| `@academorix/tenancy/native` | `TenantList`, `ScopeChip` and `ScopeList` for the app (React Native)                                        |

The scope-type factory lives in `@academorix/domain` and is re-exported here. The package names no product: the app passes its preset as `scopeTypes` and namespaces its scope storage (keys arrive as `scope.<tenantId>`).

## Test

```bash
pnpm --filter @academorix/tenancy test
```

`src/core/tenancy.test.tsx` covers the model, the active scope rules and the provider.
