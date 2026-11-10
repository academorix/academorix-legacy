# @academorix/tenancy

The tenant context for a product's apps. `TenantProvider` holds the active tenant, the tenant's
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

The scope-type factory (`defineScopeTypes`), the level resolution (`resolveScopeLevels`,
`visibleScopeLevels`, `levelLabel`) and `isWithin` live in `src/core/scopes.ts`. The package names no
product and has no workspace dependency: the app passes its preset as `scopeTypes`, namespaces its
scope storage (keys arrive as `scope.<tenantId>`), and registers its snapshot type once so the hooks
hand back the product's own tenant, membership and scope node types:

```ts
declare module "@academorix/tenancy" {
  interface TenancyRegister {
    snapshot: TenancySnapshot; // the product's type; it must satisfy TenancySnapshotShape
  }
}
```

Without a registration the hooks answer with `TenancySnapshotShape`.

## Test

```bash
pnpm --filter @academorix/tenancy test
```

`src/core/tenancy.test.tsx` covers the model, the active scope rules and the provider.
