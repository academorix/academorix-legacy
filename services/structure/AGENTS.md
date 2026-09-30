# structure — agent notes

- Owner: agent-backend-structure. Rules live in `@academorix/domain`; do not re-implement them here.
- Every query runs in `withTenant` / `withScope`; tenant and scope come only from AuthData.
- A team IS a scope node (tenancy owns the tree); structure keeps the profile.
- New scoped table → add it to migrations.test.ts.
- Secrets: none.

## PII

| Table / field | Class | Who reads it |
| ------------- | ----- | ------------ |
| All tables | public / internal | staff with `structure.edit` for writes |
