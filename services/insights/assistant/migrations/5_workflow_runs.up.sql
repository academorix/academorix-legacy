-- Scheduled AI workflows (docs/plans/ai-assistant-phases-2026-11-11.md item 9), flags off by default.
--
-- assistant_workflow_optins: a member asked for one workflow (coach morning brief, family weekly
-- summary) in this academy. Nothing runs for anyone without a row here. The member's own row only;
-- erased with the member and the academy.
-- assistant_workflow_runs: one row per (academy, workflow, recipient, period): the idempotency
-- record (a second run for the same period sends nothing) and why a run was skipped. Ids, a
-- period key and a reason word only; the text lives in ai_drafts (90 days) and the recipient's
-- notification inbox. Purged after 90 days with the drafts.

CREATE TABLE assistant_workflow_optins (
  id          uuid PRIMARY KEY,                -- awo_…
  tenant_id   uuid NOT NULL,
  user_id     uuid NOT NULL,                   -- usr_… (the recipient, the member themself)
  kind        text NOT NULL,                   -- coach_brief | family_weekly
  locale      text NOT NULL DEFAULT 'en',      -- en | ar | ru (the brief's language)
  created_at  timestamptz NOT NULL,
  CONSTRAINT assistant_workflow_optins_kind_chk CHECK (kind IN ('coach_brief', 'family_weekly')),
  CONSTRAINT assistant_workflow_optins_locale_chk CHECK (locale IN ('en', 'ar', 'ru'))
);
CREATE UNIQUE INDEX assistant_workflow_optins_uidx ON assistant_workflow_optins (tenant_id, user_id, kind);
CREATE INDEX assistant_workflow_optins_kind_idx ON assistant_workflow_optins (tenant_id, kind);

CREATE TABLE assistant_workflow_runs (
  id          uuid PRIMARY KEY,                -- awr_…
  tenant_id   uuid NOT NULL,
  kind        text NOT NULL,                   -- coach_brief | family_weekly
  subject_id  uuid NOT NULL,                   -- usr_… (the recipient)
  period_key  text NOT NULL,                   -- 2026-11-12 | 2026-W46
  status      text NOT NULL,                   -- pending | sent | skipped | failed
  reason      text NULL,                       -- ai_off | minor | not_eligible | nothing_to_say | held | …
  draft_id    uuid NULL,                       -- aid_… (the checked text)
  call_id     uuid NULL,                       -- aic_… (the metered call)
  created_at  timestamptz NOT NULL,
  updated_at  timestamptz NOT NULL,
  CONSTRAINT assistant_workflow_runs_kind_chk CHECK (kind IN ('coach_brief', 'family_weekly')),
  CONSTRAINT assistant_workflow_runs_status_chk CHECK (status IN ('pending', 'sent', 'skipped', 'failed')),
  CONSTRAINT assistant_workflow_runs_reason_chk CHECK (reason IS NULL OR char_length(reason) <= 40)
);
CREATE UNIQUE INDEX assistant_workflow_runs_uidx ON assistant_workflow_runs (tenant_id, kind, subject_id, period_key);
CREATE INDEX assistant_workflow_runs_created_idx ON assistant_workflow_runs (tenant_id, created_at);

-- assistant_workflow_optins: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS assistant_workflow_optins_tenant_idx ON assistant_workflow_optins (tenant_id);
ALTER TABLE assistant_workflow_optins ENABLE ROW LEVEL SECURITY;
ALTER TABLE assistant_workflow_optins FORCE ROW LEVEL SECURITY;
CREATE POLICY assistant_workflow_optins_tenant_isolation ON assistant_workflow_optins
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY assistant_workflow_optins_migration_bypass ON assistant_workflow_optins
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- assistant_workflow_runs: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS assistant_workflow_runs_tenant_idx ON assistant_workflow_runs (tenant_id);
ALTER TABLE assistant_workflow_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE assistant_workflow_runs FORCE ROW LEVEL SECURITY;
CREATE POLICY assistant_workflow_runs_tenant_isolation ON assistant_workflow_runs
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY assistant_workflow_runs_migration_bypass ON assistant_workflow_runs
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
