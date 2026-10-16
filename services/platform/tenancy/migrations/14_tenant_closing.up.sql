-- Tenant erasure (docs/policies/tenant-erasure.md): an academy being closed is `closing` for a
-- 30-day grace period (read-only, cancellable), after which the per-service erasure handlers
-- run. `tenants` is a global registry (no RLS); `status` now also takes `closing`.

ALTER TABLE tenants
  ADD COLUMN closing_at     timestamptz,   -- when closure was requested; null unless closing
  ADD COLUMN erase_after    timestamptz,   -- closing_at + 30 days: earliest start of erasure
  ADD COLUMN closure_reason text,          -- operator-initiated closures only (audited)
  ADD COLUMN closure_source text;          -- owner | operator
