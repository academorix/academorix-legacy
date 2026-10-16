# @academorix/db — agent rules

- Every query against a tenant-owned table runs inside `withTenant` or `withScope`. Direct ORM calls
  in a handler are a lint failure.
- Tenant and scope values come from `AuthData`, never from request input.
- Every tenant-owned table gets `ENABLE` and `FORCE` row-level security from the migration templates
  (`tenantTableSql`). Do not hand-write a policy.
- `withSystem` (system rows, `tenant_id NULL`) is for platform code with no request and, behind
  `withSystemForOperator`, operator endpoints. It never replaces `withTenant` for academy data — a
  system job reaches tenant rows through `fanOutPerTenant`. Application code never sets
  `app.bypass_rls` (ADR 0026).
- Public ids come from `newPublicId` and `toPublicId`. Never expose an internal UUID at a boundary.
- Keep the helpers generic. A product table name or literal does not belong in this package.
- Never import from `services/` or `apps/`.

## PII

| Data | Where | Notes |
| --- | --- | --- |
| Person-identifying public ids (`ath_`, `per_`, `usr_`, …) | minted and parsed here; stored by the owning service | Never logged, and never sent to analytics |
| Tenant-owned rows | the owning service's database, under RLS | This package defines the isolation; it stores nothing |
