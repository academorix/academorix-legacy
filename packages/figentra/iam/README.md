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
import { createIam, defineConditions, definePermissions, defineRoles } from "@academorix/iam";

const iam = createIam({ permissions, roles, conditions }); // the product's definitions
iam.check(grants, subject, "athletes.edit", athlete); // boolean
iam.explain(grants, subject, "athletes.edit", athlete).summary; // why / why not
iam.resolvePermissions(grants, "elite.fc.jbr").list(); // what the grants give at a node
```

- **Factory:** `definePermissions`, `defineRole` / `defineRoles`, `defineConditions` and
  `createIam` live in `src/core`. The package names no product: no permission, role, condition
  or id kind. A product keeps its catalog in its own package and binds it here (in this
  repository: `@academorix/access`).
- **Refine (`@academorix/iam/refine`, also exported from the root):** `createIamAccessControl`
  is the generic factory over a product's resource policies.
- **React (`@academorix/iam/react`):** `createIamReact(iam)` returns `IamProvider`, `useCan`,
  `useCanFn`, `useExplain` and `<Can I="…" on={…}>` for that catalog. They use no DOM, so the
  same code runs on web and native.

## Tests

- `core.test.ts` covers the engine. That includes inheritance down the tree, conditions,
  expiry and scheduled grants, restricted wildcards, and the explanations.

```bash
pnpm --filter @academorix/iam test
```
