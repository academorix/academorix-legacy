-- AI guides (docs/plans/ai-full-scope-2026-11-11.md §15, ADR 0037 addendum), behind `ai.guides`
-- (off by default; off = the endpoints answer not_found).
--
-- assistant_saved_guides: a curated walkthrough staff saved from an AI guide after reviewing it.
-- The plan is the guide player's steps: route ids, guide anchor names, the anchor's label key and
-- one short line per step (checked like any answer). No personal data: no record ids, no names of
-- children, never the page's markup. created_by is the staff member who saved it (set to null when
-- that member is erased). Every saved guide's anchors must exist in the build-time manifest
-- (checked on save, and on read: a step whose anchor is gone is dropped and the guide marked stale).

CREATE TABLE assistant_saved_guides (
  id            uuid PRIMARY KEY,                -- agd_…
  tenant_id     uuid NOT NULL,
  app           text NOT NULL,                   -- console | mobile
  title         text NOT NULL,
  plan          jsonb NOT NULL,                  -- { title, steps: GuideStep[] } (≤ 8 steps)
  created_by    uuid NULL,                       -- usr_… (the reviewer who saved it)
  created_at    timestamptz NOT NULL,
  archived_at   timestamptz NULL,
  CONSTRAINT assistant_saved_guides_app_chk CHECK (app IN ('console', 'mobile')),
  CONSTRAINT assistant_saved_guides_title_chk CHECK (char_length(title) BETWEEN 1 AND 80)
);
CREATE INDEX assistant_saved_guides_list_idx ON assistant_saved_guides (tenant_id, app, created_at);

-- assistant_saved_guides: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS assistant_saved_guides_tenant_idx ON assistant_saved_guides (tenant_id);
ALTER TABLE assistant_saved_guides ENABLE ROW LEVEL SECURITY;
ALTER TABLE assistant_saved_guides FORCE ROW LEVEL SECURITY;
CREATE POLICY assistant_saved_guides_tenant_isolation ON assistant_saved_guides
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY assistant_saved_guides_migration_bypass ON assistant_saved_guides
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
