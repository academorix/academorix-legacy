-- Tenant erasure, final slices (docs/policies/tenant-erasure.md): the `erasing` -> `erased` flip
-- and the retention periods the carve-out sweeps read.
--
-- `tenants` is a global registry (no RLS). The academy's own settings are erased with it, so the
-- retention periods in force are snapshotted onto the row when erasure begins (the hourly
-- erasure sweep); the retention sweeps of commerce / finance / safety / audit read them from
-- `POST /internal/tenancy/erasure/retention-targets`.
ALTER TABLE tenants
  ADD COLUMN erased_at                     timestamptz,  -- every service reported: status `erased`
  ADD COLUMN retention_financial_years     integer,      -- retention.financial.years at erasure start
  ADD COLUMN retention_safeguarding_years  integer,      -- retention.safeguarding.yearsAfterClose
  ADD COLUMN retention_audit_years         integer;      -- retention.audit.years

-- One receipt per (academy, service): the service finished its part of the erasure. Global like
-- `tenants` (no RLS, ids + counts only): receipts must outlive the tenant-owned rows that the
-- tenancy handler deletes. Written only by the `tenant-erasure-handled` subscription.
CREATE TABLE tenant_erasure_receipts (
  tenant_id   uuid NOT NULL,
  service     text NOT NULL,
  deleted     integer NOT NULL DEFAULT 0,
  anonymised  integer NOT NULL DEFAULT 0,
  retained    text[] NOT NULL DEFAULT '{}',
  handled_at  timestamptz NOT NULL,
  PRIMARY KEY (tenant_id, service)
);
