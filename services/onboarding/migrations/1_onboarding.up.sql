-- onboarding (spec 045): journey runs and sample-data loads.
--   journey_runs   one row per (tenant, user, journey) for the personal journey and one per
--                  (tenant, journey) for the academy journey (user_id NULL). Progress only:
--                  current step, completed / skipped steps, the finished steps' answers and the
--                  current step's Draft Envelope. Never a credential, token or uploaded file.
--   sample_loads   each "start with sample data" load: size, status, row counts created and
--                  removed. The rows themselves live in their owners, marked by the seed engine.
-- Tenant isolation: both tables are tenant-owned (RLS ENABLE + FORCE, policy on app.tenant_id;
-- template: @academorix/db tenantTableSql). Personal runs are read and written by their user only.

CREATE TABLE journey_runs (
  id              uuid PRIMARY KEY,                 -- onr_…
  tenant_id       uuid NOT NULL,
  user_id         uuid NULL,                        -- usr_…; NULL = the academy journey
  journey         text NOT NULL,                    -- personal | academy
  status          text NOT NULL,                    -- not_started | in_progress | complete
  current_step    text NULL,
  completed_steps jsonb NOT NULL,                   -- StepId[]
  skipped_steps   jsonb NOT NULL,                   -- StepId[]
  answers         jsonb NOT NULL,                   -- { [stepId]: StepAnswers }
  draft           jsonb NULL,                       -- DraftEnvelope
  deferred_at     timestamptz NULL,                 -- "Finish later" (keeps it from auto-opening)
  started_at      timestamptz NULL,
  completed_at    timestamptz NULL,
  created_at      timestamptz NOT NULL,
  updated_at      timestamptz NOT NULL
);
CREATE UNIQUE INDEX journey_runs_member_idx ON journey_runs (tenant_id, user_id, journey)
  WHERE user_id IS NOT NULL;
CREATE UNIQUE INDEX journey_runs_academy_idx ON journey_runs (tenant_id, journey)
  WHERE user_id IS NULL;

CREATE TABLE sample_loads (
  id              uuid PRIMARY KEY,                 -- sml_…
  tenant_id       uuid NOT NULL,
  size            text NOT NULL,                    -- minimal | full
  status          text NOT NULL,                    -- loading | loaded | failed | removed
  counts          jsonb NOT NULL,                   -- rows created per entity
  removed_counts  jsonb NULL,                       -- rows removed per entity
  error           text NULL,                        -- the engine's failure reason (no data)
  loaded_by       uuid NOT NULL,                    -- usr_…
  loaded_at       timestamptz NOT NULL,
  removed_at      timestamptz NULL
);
CREATE INDEX sample_loads_recent_idx ON sample_loads (tenant_id, loaded_at DESC);

-- journey_runs: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS journey_runs_tenant_idx ON journey_runs (tenant_id);
ALTER TABLE journey_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE journey_runs FORCE ROW LEVEL SECURITY;
CREATE POLICY journey_runs_tenant_isolation ON journey_runs
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY journey_runs_migration_bypass ON journey_runs
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- sample_loads: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS sample_loads_tenant_idx ON sample_loads (tenant_id);
ALTER TABLE sample_loads ENABLE ROW LEVEL SECURITY;
ALTER TABLE sample_loads FORCE ROW LEVEL SECURITY;
CREATE POLICY sample_loads_tenant_isolation ON sample_loads
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY sample_loads_migration_bypass ON sample_loads
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
