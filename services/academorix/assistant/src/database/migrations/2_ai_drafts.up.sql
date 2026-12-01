-- assistant: AI drafts and the feedback on them (docs/standards/AI.md §2.6, §2.10; ADR-0007 places them in
-- the product tier because `ai` never stores an output).
--   ai_drafts     one row per `/assistant/run` answer: who asked, which capability, the record it
--                 is about, the locale, the draft text (may name a child: personal) and every
--                 output-check result (`checks`), so a reviewer can see why a draft was held. A held
--                 draft keeps no text. Purged 90 days after creation (no approval flow yet).
--   ai_feedback   the asker's verdict on a draft (useful | wrong | not_needed | tone) and a short
--                 note; feeds the eval set (§5.4). Goes with its draft.
--   known_tenants global by design (ids only): which tenants the retention job visits.
-- Tenant isolation: ai_drafts and ai_feedback are tenant-owned (RLS ENABLE + FORCE, policy on
-- app.tenant_id; template: @academorix/db tenantTableSql). Reads are the asker's own rows.

CREATE TABLE ai_drafts (
  id              uuid PRIMARY KEY,                 -- aid_…
  tenant_id       uuid NOT NULL,
  asker_id        uuid NOT NULL,                    -- usr_…
  capability      text NOT NULL,
  subject_kind    text NULL,
  subject_id      text NULL,
  locale          text NOT NULL,                    -- en | ar | ru
  status          text NOT NULL,                    -- generated | held
  content         text NOT NULL DEFAULT '',         -- empty when held
  checks          jsonb NOT NULL,
  model           text NOT NULL,
  call_id         uuid NULL,                        -- aic_… (the metered engine call)
  created_at      timestamptz NOT NULL,
  CONSTRAINT ai_drafts_status_chk CHECK (status IN ('generated', 'held')),
  CONSTRAINT ai_drafts_held_empty_chk CHECK (status <> 'held' OR content = '')
);
CREATE INDEX ai_drafts_asker_idx ON ai_drafts (asker_id, created_at DESC);
CREATE INDEX ai_drafts_tenant_created_idx ON ai_drafts (tenant_id, created_at);

CREATE TABLE ai_feedback (
  id              uuid PRIMARY KEY,                 -- aif_…
  tenant_id       uuid NOT NULL,
  draft_id        uuid NOT NULL REFERENCES ai_drafts (id) ON DELETE CASCADE,
  verdict         text NOT NULL,
  note            text NOT NULL DEFAULT '',
  actor_id        uuid NOT NULL,                    -- usr_…
  created_at      timestamptz NOT NULL,
  CONSTRAINT ai_feedback_verdict_chk CHECK (verdict IN ('useful', 'wrong', 'not_needed', 'tone'))
);
CREATE UNIQUE INDEX ai_feedback_draft_actor_uidx ON ai_feedback (draft_id, actor_id);
CREATE INDEX ai_feedback_tenant_idx ON ai_feedback (tenant_id);

-- ─── global by design (ids only) ────────────────────────────────────────────────────────────
CREATE TABLE known_tenants (
  tenant_id     uuid PRIMARY KEY,
  first_seen_at timestamptz NOT NULL
);

-- ai_drafts: RLS (tenantTableSql)
ALTER TABLE ai_drafts ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_drafts FORCE ROW LEVEL SECURITY;
CREATE POLICY ai_drafts_tenant_isolation ON ai_drafts
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY ai_drafts_migration_bypass ON ai_drafts
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- ai_feedback: RLS (tenantTableSql)
ALTER TABLE ai_feedback ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_feedback FORCE ROW LEVEL SECURITY;
CREATE POLICY ai_feedback_tenant_isolation ON ai_feedback
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY ai_feedback_migration_bypass ON ai_feedback
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
