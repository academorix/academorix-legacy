# @academorix/iam-core

The authorization factory. Pure TypeScript: the backend, the console and the app run the same
rules. Clients use the answer to hide UI. The server's answer is the authority. It names no
product: a product defines its catalog, roles and conditions with this factory and binds them in
its own package (Academorix: `@academorix/iam`, `packages/academorix/iam`).

## Model

| Piece      | What it is                                                                                                                                                      |
| ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Permission | A dotted key from the catalog (`notes.read`, `invoices.refund`). `restricted` keys are never reached by a wildcard.                                              |
| Role       | A bundle of permissions (`defineRole`). Entries can carry a condition: `{ permission: "notes.write", when: "own-teams" }`.                                      |
| Condition  | A pure predicate over the subject and the object (`own-teams`, `self`, `own-records`).                                                                          |
| Grant      | A role (or one permission) for one subject on a scope path. It covers the node and every descendant. It can also carry conditions and `startsAt` / `expiresAt`. |
| Object     | `{ type, id, scopePath, ownerIds? }`. `ownerIds` names the owners that conditions test.                                                                         |

## API

- **Factory:** `definePermissions`, `defineRole` / `defineRoles`, `defineConditions` and
  `createIam` live in `src/core`. `isWithin` / `covers` are the scope-path rule (ltree `<@`).
- **Refine (`@academorix/iam-core/refine`):** `createIamAccessControl` is the generic factory.
- **React (`@academorix/iam-core/react`):** `createIamReact(iam)` gives `IamProvider`, `useCan`,
  `useCanFn`, `useExplain` and `<Can I="…" on={…}>` bound to one catalog. They use no DOM, so the
  same code runs on web and native.

## Tests

- `core.test.ts` covers the engine on a made-up catalog: inheritance down the tree, conditions,
  expiry and scheduled grants, restricted wildcards, and the explanations.
- `react.test.tsx` covers the bindings on the same kind of catalog.

```bash
pnpm --filter @academorix/iam-core test
```
