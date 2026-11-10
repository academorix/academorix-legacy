# @academorix/db — agent rules

- Every query against a tenant-owned table runs inside `withTenant` or `withScope`. Direct ORM calls
  in a handler are a lint failure.
- Tenant and scope values come from `AuthData`, never from request input.
- Every tenant-owned table gets `ENABLE` and `FORCE` row-level security from the migration templates
  (`tenantTableSql`). Do not hand-write a policy.
- Public ids come from `newPublicId` and `toPublicId`. Never expose an internal UUID at a boundary.
- Keep the helpers generic. A product table name, id prefix table or literal does not belong in this
  package: the product binds `definePublicIds`, `defineEntityIds` and `defineTenantContext` in its own
  code (here: `services/lib/db.ts`, which services import from).
- Never import from `services/` or `apps/`.

## PII

| Data | Where | Notes |
| --- | --- | --- |
| Person-identifying public ids (`ath_`, `per_`, `usr_`, …) | minted and parsed here; stored by the owning service | Never logged, and never sent to analytics |
| Tenant-owned rows | the owning service's database, under RLS | This package defines the isolation; it stores nothing |
