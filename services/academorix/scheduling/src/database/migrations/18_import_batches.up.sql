-- scheduling, step 18 (row MS-1e, undo for an import): one row per import run that wrote rows, so the run can be taken out again.
--
-- import_batches: the kind of import (the session history today), who ran it and when, and the ids it CREATED (never a row the
-- import only matched as already loaded). `created_ids` holds ids only: no name, title or value. `status` goes done -> undone once;
-- an undone batch cannot be undone again. The undo itself (history-undo.ts) removes only the created rows nothing depends on.
--
-- Tenant isolation: RLS ENABLE + FORCE (template: @academorix/db tenantTableSql).

CREATE TABLE import_batches (
  id          uuid PRIMARY KEY,                    -- imb_…
  tenant_id   uuid NOT NULL,
  kind        text NOT NULL CHECK (kind IN ('session_history')),
  created_by  uuid NOT NULL,                       -- usr_… who ran the import
  created_at  timestamptz NOT NULL,
  status      text NOT NULL CHECK (status IN ('done', 'undone')),
  created_ids jsonb NOT NULL,                      -- the ids of the rows it created (events), ids only
  undone_at   timestamptz NULL,
  undone_by   uuid NULL,                           -- usr_…
  removed_ids jsonb NULL,                          -- [{ id, scopePath }] the sessions an undo removed (ids and scope paths only), kept so the events and the audit line can be sent again
  published_at timestamptz NULL                    -- set once the undo's events and audit line went out
);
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
