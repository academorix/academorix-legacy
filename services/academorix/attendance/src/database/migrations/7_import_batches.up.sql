-- attendance, step 7 (row MS-1e, undo for an import): one row per attendance-history run that wrote marks, so the run can be undone.
--
-- import_batches: who ran the import and when, the marks it CREATED (`created_ids`: "<event id>:<athlete id>" pairs, ids only, never a
-- mark the import only matched as already loaded) and the registers it created (`created_registers`: event ids). No name, note or
-- status is kept here. `status` goes done -> undone once. The undo (history-undo.ts) removes only created marks nobody has corrected
-- since, then the created registers left with no marks.
--
-- Tenant isolation: RLS ENABLE + FORCE (template: @academorix/db tenantTableSql).

CREATE TABLE import_batches (
  id                 uuid PRIMARY KEY,                   -- imb_…
  tenant_id          uuid NOT NULL,
  kind               text NOT NULL CHECK (kind IN ('attendance_history')),
  created_by         uuid NOT NULL,                      -- usr_…
  created_at         timestamptz NOT NULL,
  status             text NOT NULL CHECK (status IN ('done', 'undone')),
  created_ids        jsonb NOT NULL,                     -- ["<event id>:<athlete id>", …]
  created_registers  jsonb NOT NULL,                     -- [event id, …]
  undone_at          timestamptz NULL,
  undone_by          uuid NULL,                          -- usr_…
  removed_ids        jsonb NULL,                         -- ["<event id>:<athlete id>", …] the marks an undo removed, kept so its events and audit line can be sent again
  published_at       timestamptz NULL                    -- set once the undo's events and audit line went out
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
