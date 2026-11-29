-- Match Day (plan ai-full-scope §16): the match event log, the source of truth for the score,
-- minutes, the result entered at full time and the athletes' match stats. Offline-first: the
-- coach's device makes `client_event_id`, and the batch sync is idempotent on it per fixture.
-- Opponents are never recorded by name or player. `note_text` is the coach's own words (staff
-- only; never on a family view, a notification or a model prompt).
-- Tenant isolation: RLS ENABLE + FORCE (template: @academorix/db tenantTableSql).

CREATE TABLE match_events (
  id                 uuid PRIMARY KEY,           -- mev_…
  tenant_id          uuid NOT NULL,
  fixture_id         uuid NOT NULL,              -- fxt_…
  kind               text NOT NULL,              -- kickoff | goal | shot | substitution | card | injury_flag | period_end | full_time | note
  minute             int NOT NULL,
  period             int NOT NULL,
  side               text NULL,                  -- goal / shot: ours | theirs
  athlete_id         uuid NULL,                  -- ours only
  assist_athlete_id  uuid NULL,
  in_athlete_id      uuid NULL,
  out_athlete_id     uuid NULL,
  card               text NULL,                  -- yellow | red
  on_pitch           text[] NOT NULL DEFAULT '{}', -- kickoff of period 1: the starters (ath_… ids)
  note_text          text NULL,                  -- coach only
  client_event_id    text NOT NULL,
  recorded_by        uuid NOT NULL,
  recorded_at        timestamptz NOT NULL,
  voided_at          timestamptz NULL,
  voided_by          uuid NULL,
  CONSTRAINT match_events_client_unique UNIQUE (fixture_id, client_event_id),
  CONSTRAINT match_events_kind_check CHECK (kind IN ('kickoff','goal','shot','substitution','card','injury_flag','period_end','full_time','note')),
  CONSTRAINT match_events_side_check CHECK (side IS NULL OR side IN ('ours','theirs'))
);
CREATE INDEX match_events_fixture_idx ON match_events (fixture_id, period, minute);

-- match_events: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS match_events_tenant_idx ON match_events (tenant_id);
ALTER TABLE match_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE match_events FORCE ROW LEVEL SECURITY;
CREATE POLICY match_events_tenant_isolation ON match_events
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY match_events_migration_bypass ON match_events
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
