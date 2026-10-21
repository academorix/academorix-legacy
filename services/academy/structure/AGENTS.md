# structure — agent notes

- Owner: agent-backend-structure. Rules live in `@academorix/domain`; do not re-implement them here.
- Every query runs in `withTenant` / `withScope`; tenant and scope come only from AuthData.
- A team IS a scope node (tenancy owns the tree); structure keeps the profile.
- Seasons, registration windows, age rules and the rollover are tenancy's only (row 2.40) — never
  add a second `structure_seasons` here.
- New scoped table → add it to migrations.test.ts.
- Custom attributes (row 2.52b): the key is fixed, rows are archived never deleted (values may exist
  in people's enrollment `attributes`), a breaking change bumps `version`. Rules live in
  `@academorix/domain` (`custom-attributes.ts`).
- Secrets: none.

## PII

| Table / field | Class | Who reads it |
| ------------- | ----- | ------------ |
| All tables | public / internal | staff with `structure.edit` for writes |
| `structure_custom_attributes` | internal (definitions only; no answers) | any member reads; `structure.edit` writes |
