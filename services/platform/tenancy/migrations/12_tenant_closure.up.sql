-- Tenant erasure (docs/policies/tenant-erasure.md): an academy being closed is `closing` for a
-- 30-day grace (read-only, cancellable), then `erasing` once the erasure event is published.
-- `tenants` is the global registry (no RLS) — unchanged; these columns are null while active.
-- No personal data: timestamps, a user id and the operator's free-text reason.

ALTER TABLE tenants
  ADD COLUMN closing_requested_at timestamptz NULL,
  ADD COLUMN erase_after          timestamptz NULL,
  ADD COLUMN closing_requested_by text NULL,   -- usr_… of the owner or operator
  ADD COLUMN closing_reason       text NULL;
