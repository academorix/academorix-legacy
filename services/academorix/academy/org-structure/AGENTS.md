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

## Generated files

- The service is declared in `service.declaration.ts` (literals only; the generator reads it, never runs it).
  `pnpm academorix gen service academorix/academy/org-structure` writes `encore.service.ts`, `db.ts`, `orm.ts`,
  `cache.ts`, `audit-publish.ts`, `support-recorder.ts`, `erasure.ts` and `api.ts`; `--check` exits 1 when one is
  stale, missing or edited by hand. **Never edit those eight files**: change the declaration and run the command.
- A new endpoint is declared there too (its handler is a plain function in `tree.ts` or `custom-attributes.ts`:
  `(ctx, req, prepared) => { out, audit }` for a write, `(ctx, req) => out` for a read); the hand-written
  `demo-*.ts` endpoints are listed under `handWritten`. The order in the generated wrapper is fixed:
  permission, input checks, key and replay, one transaction, audit.

## PII

| Table / field | Class | Who reads it |
| ------------- | ----- | ------------ |
| All tables | public / internal | staff with `structure.edit` for writes |
| `structure_custom_attributes` | internal (definitions only; no answers) | any member reads; `structure.edit` writes |
