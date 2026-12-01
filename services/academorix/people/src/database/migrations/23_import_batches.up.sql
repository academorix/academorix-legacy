-- people, step 23 (row MS-1e / ACA-688, undo for an athlete import): one row per athlete-import run that created athletes, so the run
-- can be taken out again.
--
-- import_batches: the kind of import (the athletes file today), who ran it and when, and the ids it CREATED (never a row the import
-- only matched as already loaded). `run_key` is the import's idempotency key: a background run that resumes after a crash adds its
-- later athletes to the same batch instead of starting a second one. `created_ids` holds athlete ids only: no name, no contact, no
-- value. `status` goes done -> undone once. The undo (import-batches.ts) ARCHIVES the created athletes, the console's only "delete":
-- history, invoices and attendance keep them, and an archived athlete can be restored.
--
-- Tenant isolation: RLS ENABLE + FORCE (template: @academorix/db tenantTableSql).

CREATE TABLE import_batches (
  id          uuid PRIMARY KEY,                    -- imb_…
  tenant_id   uuid NOT NULL,
  kind        text NOT NULL CHECK (kind IN ('athletes')),
  run_key     text NOT NULL,                       -- the import's idempotency key
  created_by  uuid NOT NULL,                       -- usr_… who ran the import
  created_at  timestamptz NOT NULL,
  status      text NOT NULL CHECK (status IN ('done', 'undone')),
  created_ids jsonb NOT NULL,                      -- the athletes it created (ath_…), ids only
  undone_at   timestamptz NULL,
  undone_by   uuid NULL                            -- usr_…
);
CREATE UNIQUE INDEX import_batches_run_key_idx ON import_batches (tenant_id, kind, run_key);
CREATE INDEX import_batches_tenant_created_idx ON import_batches (tenant_id, created_at DESC);

-- import_batches: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS import_batches_tenant_idx ON import_batches (tenant_id);
ALTER TABLE import_batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE import_batches FORCE ROW LEVEL SECURITY;
CREATE POLICY import_batches_tenant_isolation ON import_batches
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY import_batches_migration_bypass ON import_batches
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
