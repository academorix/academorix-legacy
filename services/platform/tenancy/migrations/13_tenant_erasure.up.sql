-- Tenant erasure, after the closing grace period (docs/policies/tenant-erasure.md).
--
-- tenants gains the erasure phase: `closing` (12_tenant_closing) → `erasing` (the grace period
-- ended; every service is erasing its rows) → `erased` (every service reported). The row stays
-- as a tombstone with the academy's name and slug anonymised; accounts and Figentra ID persons
-- are untouched.

ALTER TABLE tenants
  ADD COLUMN erasing_at           timestamptz,  -- when erasure started (status erasing / erased)
  ADD COLUMN erased_at            timestamptz,  -- when the last service reported (status erased)
  ADD COLUMN erasure_retention    jsonb,        -- ErasureRetentionV1 snapshot taken at erasing_at
  ADD COLUMN erasure_published_at timestamptz;  -- last `due` publish (the sweep re-sends daily
                                                -- to services that have not reported)

-- One row per (academy, service): what the service's erasure handler reported.
-- Global by design, like `tenants` (no RLS): the academy is gone, so no member session could
-- ever read it, and it holds ids, counts, table names and dates only — never a record's content.
CREATE TABLE tenant_erasure_steps (
  tenant_id           uuid NOT NULL,                -- the erased academy (tenants.id)
  service             text NOT NULL,                -- the Encore service that erased its rows
  status              text NOT NULL,                -- done | kept | blocked
  deleted             integer NOT NULL,             -- rows deleted, all passes so far
  anonymised          integer NOT NULL,             -- rows anonymised or sealed in place
  kept_tables         text[] NOT NULL DEFAULT '{}', -- tables kept on purpose (financial, safeguarding, audit)
  retained_tables     text[] NOT NULL DEFAULT '{}', -- tables that refused deletion unexpectedly (blocked)
  kept_until          timestamptz,                  -- next date the kept rows may go (a `purge` is sent then)
  purge_requested_at  timestamptz,                  -- last `purge` publish for kept_until
  reported_at         timestamptz NOT NULL,
  PRIMARY KEY (tenant_id, service)
);
-- The sweep's two questions: which kept steps are due a purge, which tenants still wait.
CREATE INDEX tenant_erasure_steps_due_idx ON tenant_erasure_steps (kept_until) WHERE status = 'kept';
CREATE INDEX tenants_erasure_idx ON tenants (status) WHERE status IN ('closing', 'erasing');
