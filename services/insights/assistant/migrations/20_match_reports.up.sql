-- Match Day M2 (plan ai-full-scope §16): per-role match reports after full time. An AI draft
-- (its `ai_drafts` row, `draft_id`) is copied here as `body`, which the coach may edit; families
-- see a report only once a coach approved it (`status = 'approved'`).
--   role                 coach | guardian | athlete | owner (medical gets a non-AI follow-up list)
--   subject_athlete_id   guardian / athlete: the one child the report is about (ath_…); null otherwise
--   body                 the report text (may name that child by first name: personal). Never an
--                        injury, a card, the coach's note or the opponent's name (facts allow-list)
-- Numbered 20 (a lane-local number; the merge step renumbers it after the other lanes' migrations).
-- Tenant isolation: RLS ENABLE + FORCE (template: @academorix/db tenantTableSql).

CREATE TABLE match_report_drafts (
  id                  uuid PRIMARY KEY,               -- mrp_…
  tenant_id           uuid NOT NULL,
  fixture_id          uuid NOT NULL,                  -- fxt_…
  team_id             uuid NOT NULL,                  -- team_…
  team_name           text NOT NULL,
  role                text NOT NULL,
  subject_athlete_id  uuid NULL,
  locale              text NOT NULL,                  -- en | ar | ru
  draft_id            uuid NULL,                      -- aid_… (the stored AI draft)
  body                text NOT NULL,
  status              text NOT NULL DEFAULT 'draft',
  created_by          uuid NOT NULL,                  -- usr_… (the coach who asked)
  created_at          timestamptz NOT NULL,
  approved_by         uuid NULL,
  approved_at         timestamptz NULL,
  updated_at          timestamptz NOT NULL,
  CONSTRAINT match_report_drafts_role_chk CHECK (role IN ('coach','guardian','athlete','owner')),
  CONSTRAINT match_report_drafts_status_chk CHECK (status IN ('draft','approved','discarded')),
  CONSTRAINT match_report_drafts_subject_chk CHECK ((role IN ('guardian','athlete')) = (subject_athlete_id IS NOT NULL))
);
CREATE UNIQUE INDEX match_report_drafts_one_idx ON match_report_drafts
  (fixture_id, role, COALESCE(subject_athlete_id, '00000000-0000-0000-0000-000000000000'::uuid), locale);
CREATE INDEX match_report_drafts_status_idx ON match_report_drafts (status, created_at DESC);

-- match_report_drafts: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS match_report_drafts_tenant_idx ON match_report_drafts (tenant_id);
ALTER TABLE match_report_drafts ENABLE ROW LEVEL SECURITY;
ALTER TABLE match_report_drafts FORCE ROW LEVEL SECURITY;
CREATE POLICY match_report_drafts_tenant_isolation ON match_report_drafts
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY match_report_drafts_migration_bypass ON match_report_drafts
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
