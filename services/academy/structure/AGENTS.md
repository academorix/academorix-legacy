# structure — agent notes

- Owner: agent-backend-structure. Rules live in `@academorix/domain`; do not re-implement them here.
- Every query runs in `withTenant` / `withScope`; tenant and scope come only from AuthData.
- A team IS a scope node (tenancy owns the tree); structure keeps the profile.
- Seasons, registration windows, age rules and the rollover are tenancy's only (row 2.40) — never
  add a second `structure_seasons` here.
- New scoped table → add it to migrations.test.ts.
- Secrets: none.

## PII

| Table / field | Class | Who reads it |
| ------------- | ----- | ------------ |
| All tables | public / internal | staff with `structure.edit` for writes |
