-- Auto stories (plan ai-full-scope §17): branded story drafts from match moments, milestones, other
-- sports' results, a coach's training highlight and the Studio drill of the week. A draft waits for
-- the team's coach or a media admin unless it is a child-free score card the academy lets auto-post;
-- approved drafts go to the community service through the typed contract
-- (services/lib/contracts/community.ts) and `community_story_id` keeps its answer.
--   trigger_kind         lineup_confirmed | goal | half_time | full_time | player_of_match | milestone |
--                        swimming_pb | athletics_time | belt_grading | gymnastics_medal | tournament_win |
--                        training_highlight | drill_of_week
--   dedupe_key           one draft per source moment (`goal:mle_…`, `full_time:fxt_…`, `milestone:awd_…`);
--                        null for coach-started drafts
--   source_refs          ids only: fixture, log entry, award, drill
--   card                 the template's facts (team name, score, consented first names, result): personal
--   captions             { en, ar, ru } (personal: may name a consented child by first name; never the
--                        opponent, never a child without photo consent)
--   media_refs           [{ fileId: fil_…, athleteIds: [ath_…] }] (file slots, never a URL)
--   tagged_athlete_ids   children kept after the photo consent check (ath_…)
--   consent_check        { tagged, leftOut, droppedMedia, checkedAt } (ids and counts)
-- Kept 90 days after it was made, decided or not (stories/retention.ts).
-- Numbered 21 (a lane-local number after 20_match_reports; the merge step renumbers it).
-- Tenant isolation: RLS ENABLE + FORCE (template: @academorix/db tenantTableSql).

CREATE TABLE assistant_story_drafts (
  id                  uuid PRIMARY KEY,               -- sdr_…
  tenant_id           uuid NOT NULL,
  trigger_kind        text NOT NULL,
  dedupe_key          text NULL,
  source_refs         jsonb NOT NULL,
  fixture_id          uuid NULL,                      -- fxt_…
  team_id             uuid NOT NULL,                  -- team_…
  team_name           text NOT NULL,
  scope_path          text NOT NULL,
  sport_key           text NOT NULL,
  template            text NOT NULL,
  frame               text NOT NULL,
  card                jsonb NOT NULL,
  media_refs          jsonb NOT NULL,
  audience            text NOT NULL,
  captions            jsonb NOT NULL,
  caption_source      text NOT NULL,                  -- ai | template | edited
  draft_id            uuid NULL,                      -- aid_… (the English AI caption's draft)
  tagged_athlete_ids  text[] NOT NULL DEFAULT '{}',
  consent_check       jsonb NOT NULL,
  save_to_highlights  boolean NOT NULL,
  status              text NOT NULL,
  community_story_id  text NULL,
  created_by          uuid NULL,                      -- usr_… (a coach); null when the system drafted it
  decided_by          uuid NULL,                      -- usr_… (approved / discarded by)
  decided_at          timestamptz NULL,
  created_at          timestamptz NOT NULL,
  updated_at          timestamptz NOT NULL,
  CONSTRAINT assistant_story_drafts_status_chk
    CHECK (status IN ('draft','needs_approval','approved','auto_posted','discarded')),
  CONSTRAINT assistant_story_drafts_audience_chk CHECK (audience IN ('team','academy')),
  CONSTRAINT assistant_story_drafts_source_chk CHECK (caption_source IN ('ai','template','edited'))
);
CREATE UNIQUE INDEX assistant_story_drafts_dedupe_idx ON assistant_story_drafts (tenant_id, dedupe_key)
  WHERE dedupe_key IS NOT NULL;
CREATE INDEX assistant_story_drafts_status_idx ON assistant_story_drafts (status, created_at DESC);
CREATE INDEX assistant_story_drafts_fixture_idx ON assistant_story_drafts (fixture_id);

-- assistant_story_drafts: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS assistant_story_drafts_tenant_idx ON assistant_story_drafts (tenant_id);
ALTER TABLE assistant_story_drafts ENABLE ROW LEVEL SECURITY;
ALTER TABLE assistant_story_drafts FORCE ROW LEVEL SECURITY;
CREATE POLICY assistant_story_drafts_tenant_isolation ON assistant_story_drafts
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY assistant_story_drafts_migration_bypass ON assistant_story_drafts
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
