# @academorix/iam

The single source of truth for authorization. Pure TypeScript: the backend, the console and
the app run the same rules. Clients use the answer to hide UI. The server's answer is the
authority.

## Model

| Piece      | What it is                                                                                                                                                      |
| ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Permission | A dotted key from the catalog (`athletes.create`, `invoices.refund`). `restricted` keys (safeguarding cases, the medical card) are never reached by a wildcard. |
| Role       | A bundle of permissions (`defineRole`). Entries can carry a condition: `{ permission: "attendance.take", when: "own-teams" }`.                                  |
| Condition  | A pure predicate over the subject and the object (`own-teams`, `own-children`, `self`, `own-records`).                                                          |
| Grant      | A role (or one permission) for one subject on a scope path. It covers the node and every descendant. It can also carry conditions and `startsAt` / `expiresAt`. |
| Object     | `{ type, id, scopePath, ownerIds? }`. `ownerIds` names the owners (athlete, team, author) that conditions test.                                                 |

## API

```ts
import { check, explain, resolvePermissions, roleCan } from "@academorix/iam";

check(grants, subject, "athletes.edit", athlete); // boolean
explain(grants, subject, "athletes.edit", athlete).summary; // "Denied: Coach allows this only for their own teams."
resolvePermissions(grants, "elite.fc.jbr").list(); // what the grants give at a node
roleCan("finance", "wallet.adjust"); // role-level (fixtures, legacy callers)
```

- **Factory:** `definePermissions`, `defineRole` / `defineRoles`, `defineConditions` and
  `createIam` live in `src/core`.
- **Academorix definitions:** these live in `src/academorix/*`. They cover the catalog, the
  roles (owner, admin, branch_manager, front_desk, finance, head_coach, coach, dsl, guardian,
  athlete, medical and viewer), the conditions, and the console's resource map.
- **Refine (`@academorix/iam/refine`):** `createIamAccessControl` is the generic factory.
  `createConsoleAccessControl` is the console preset.
- **React (`@academorix/iam/react`):** `IamProvider`, `useCan`, `useCanFn`, `useExplain` and
  `<Can I="…" on={…}>`. They use no DOM, so the same code runs on web and native.
- **Tenancy bridge:** `tenancyPermissionCheck` backs `useCan` from `@academorix/tenancy`.

## Tests

- `core.test.ts` covers the engine. That includes inheritance down the tree, conditions,
  expiry and scheduled grants, restricted wildcards, and the explanations.
- `academorix.test.ts` checks the role bundles against the role constants they replaced and
  against `COMMERCE_PERMISSIONS`.
- `console-resources.test.ts` is the **parity test**. It covers every resource × action ×
  console role, compared with the frozen legacy matrix.

```bash
pnpm --filter @academorix/iam test
```
