# @academorix/access

Academorix's authorization definitions. The engine is `@academorix/iam` (a product-free factory);
this package is the product side: what the permissions, roles and conditions are.

## Public surface

| Entry | Exports |
| --- | --- |
| `@academorix/access` | Everything `@academorix/iam` exports, plus `ACADEMORIX_PERMISSIONS`, `ACADEMORIX_ROLES`, `ACADEMORIX_CONDITIONS`, `academorixIam`, the bound `check` / `explain` / `resolvePermissions`, `roleCan` / `roleMayHave` / `consoleRolesWith`, `CONSOLE_AREAS` and `canOpenConsolePath`, `CONSOLE_RESOURCE_POLICIES` and `createConsoleAccessControl`, the API key levels (`apiKeyGrants`, `validateApiKeyPermissions` …), `grantsFromMe` / `subjectFromMe`, `tenancyPermissionCheck`, and the access-log projection (`toAccessLogEntry`, `projectAccessLog`, `guardianAccessLog`) |
| `@academorix/access/react` | `IamProvider`, `useCan`, `useCanFn`, `useExplain`, `<Can>` bound to the catalog, plus `createIamReact` |

```ts
import { check, explain, resolvePermissions, roleCan } from "@academorix/access";

check(grants, subject, "athletes.edit", athlete); // boolean
explain(grants, subject, "athletes.edit", athlete).summary; // "Denied: Coach allows this only for their own teams."
resolvePermissions(grants, "elite.fc.jbr").list(); // what the grants give at a node
roleCan("finance", "wallet.adjust"); // role-level (fixtures, legacy callers)
```

The roles are owner, admin, branch_manager, front_desk, finance, head_coach, coach, dsl, guardian,
athlete, medical and viewer. `tenancyPermissionCheck` backs `useCan` from `@academorix/tenancy`.

## Tests

- `src/iam/academorix.test.ts` checks the role bundles against the role constants they replaced and
  against `COMMERCE_PERMISSIONS`.
- `src/iam/console-resources.test.ts` is the **parity test**. It covers every resource × action ×
  console role, compared with the frozen legacy matrix.
- `src/audit/access-log.test.ts` checks the "who viewed" projection.

```bash
pnpm --filter @academorix/access test
```
