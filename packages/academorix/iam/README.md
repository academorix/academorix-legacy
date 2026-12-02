# @academorix/iam

Academorix's authorization: the single source of truth for who may do what. It binds the
Academorix catalog, roles and conditions to the product-free factory in `@academorix/iam-core`
(`packages/figentra/iam`) and re-exports that factory, so callers import one package.

## API

```ts
import { check, explain, resolvePermissions, roleCan } from "@academorix/iam";

check(grants, subject, "athletes.edit", athlete); // boolean
explain(grants, subject, "athletes.edit", athlete).summary; // "Denied: Coach allows this only for their own teams."
resolvePermissions(grants, "elite.fc.jbr").list(); // what the grants give at a node
roleCan("finance", "wallet.adjust"); // role-level (fixtures, legacy callers)
```

- **Definitions:** `src/core/permissions/permissions.ts` (the catalog), `src/core/permissions/roles.ts` (owner, admin,
  branch_manager, front_desk, finance, head_coach, coach, dsl, guardian, athlete, medical and
  viewer), `src/core/permissions/conditions.ts`, `src/core/console/console-areas.ts` and `src/core/console/console-resources.ts` (the
  console's resource map), `src/core/permissions/permission-risk.ts` (one risk level per key) and
  `src/core/access/api-keys.ts`.
- **Session glue:** `src/core/access/academy.ts` maps today's `Me` and domain `Role` to grants and subjects.
- **Refine (`@academorix/iam/refine`):** the generic `createIamAccessControl`;
  `createConsoleAccessControl` is the console preset.
- **React (`@academorix/iam/react`):** `IamProvider`, `useCan`, `useCanFn`, `useExplain` and
  `<Can I="…" on={…}>`, bound to the Academorix catalog.
- **Tenancy bridge:** `tenancyPermissionCheck` backs `useCan` from `@academorix/tenancy`.

## Tests

- `academorix.test.ts` checks the role bundles against the role constants they replaced and
  against `COMMERCE_PERMISSIONS`.
- `console-resources.test.ts` is the **parity test**. It covers every resource × action ×
  console role, compared with the frozen legacy matrix.

```bash
pnpm --filter @academorix/iam test
```
