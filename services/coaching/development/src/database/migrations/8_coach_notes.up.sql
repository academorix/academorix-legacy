-- development: coach notes (§14.1, row 2.57) — a coach's free-text observation on an athlete,
-- written on one of the athlete's teams. `coach_only` notes are read by the team's staff only;
-- `family` notes are also read by the athlete's guardians and the athlete. The body never
-- leaves this table except through the notes endpoints (audit records ids only; the
-- `coach-note-shared` event carries a ≤ 90-char preview for the guardians' notification).
-- Tenant isolation: RLS ENABLE + FORCE, policy on app.tenant_id (template: tenantTableSql).

CREATE TABLE coach_notes (
  id              uuid PRIMARY KEY,                 -- cno_…
  tenant_id       uuid NOT NULL,
  athlete_id      uuid NOT NULL,                    -- ath_…
  team_id         uuid NOT NULL,                    -- tea_… the placement the coach wrote it on
  author_user_id  uuid NOT NULL,                    -- usr_…
  author_name     text NOT NULL,
  body            text NOT NULL,
  visibility      text NOT NULL,                    -- coach_only | family
  period          text NULL,                        -- free label: "2026/27", "Term 1"
  shared_at       timestamptz NULL,                 -- last time it became `family`
  created_at      timestamptz NOT NULL,
  updated_at      timestamptz NOT NULL
);
CREATE INDEX coach_notes_athlete_idx ON coach_notes (athlete_id, created_at DESC);
CREATE INDEX coach_notes_team_idx ON coach_notes (team_id, created_at DESC);

-- coach_notes: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS coach_notes_tenant_idx ON coach_notes (tenant_id);
ALTER TABLE coach_notes ENABLE ROW LEVEL SECURITY;
ALTER TABLE coach_notes FORCE ROW LEVEL SECURITY;
CREATE POLICY coach_notes_tenant_isolation ON coach_notes
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY coach_notes_migration_bypass ON coach_notes
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
