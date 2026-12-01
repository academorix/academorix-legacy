-- L-C1 (ACA-1452, flag video.seasonReel): the season in review reel for a family. A reel is a
-- record of one child's season (sessions attended, awards, best moments by fixed rules) and the
-- ids of the approved highlight reels it links to; never a video file, a frame, a face or a URL.
-- The decisions table is the consent record (who agreed or withdrew, when, against which words):
-- append-only in a live academy; the tenant-erasure path alone may delete it.
-- Tenant isolation: RLS ENABLE + FORCE on both (template: @academorix/db tenantTableSql).

CREATE TABLE video_season_reels (
  id               uuid PRIMARY KEY,                -- vsr_…
  tenant_id        uuid NOT NULL,
  athlete_id       uuid NOT NULL,                   -- ath_… (whose season)
  season_id        text NOT NULL,                   -- sea_… (the academy's season)
  season_ends_on   text NOT NULL,                   -- YYYY-MM-DD, for retention
  status           text NOT NULL,
  content          jsonb NULL,                      -- SeasonReelContent once made
  error_code       text NULL,
  created_by       uuid NOT NULL,                   -- usr_… (the guardian who asked)
  created_at       timestamptz NOT NULL,
  ready_at         timestamptz NULL,
  retention_until  timestamptz NOT NULL,            -- 60 days after the season ends
  CONSTRAINT video_season_reels_status_ck CHECK (status IN ('making', 'ready', 'failed')),
  CONSTRAINT video_season_reels_content_ck CHECK (status <> 'ready' OR content IS NOT NULL)
);
CREATE UNIQUE INDEX video_season_reels_one_idx ON video_season_reels (tenant_id, athlete_id, season_id);
CREATE INDEX video_season_reels_retention_idx ON video_season_reels (tenant_id, retention_until);

CREATE TABLE video_season_reel_consents (
  id                uuid PRIMARY KEY,               -- vsc_…
  tenant_id         uuid NOT NULL,
  athlete_id        uuid NOT NULL,                  -- ath_…
  decision          text NOT NULL,
  decider_role      text NOT NULL,
  decided_by        uuid NOT NULL,                  -- usr_…
  decided_by_name   text NOT NULL,                  -- the decider's display name (guardians see it)
  text_version      text NULL,                      -- the agreement's words, for an agreement
  decided_at        timestamptz NOT NULL,
  CONSTRAINT video_season_reel_consents_decision_ck CHECK (decision IN ('agreed', 'withdrawn')),
  CONSTRAINT video_season_reel_consents_role_ck CHECK (decider_role IN ('guardian', 'adult_self')),
  CONSTRAINT video_season_reel_consents_version_ck CHECK (decision <> 'agreed' OR text_version IS NOT NULL)
);
CREATE INDEX video_season_reel_consents_athlete_idx
  ON video_season_reel_consents (tenant_id, athlete_id, decided_at);

CREATE OR REPLACE FUNCTION video_season_reel_consents_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE'
     AND current_setting('app.erasing', true) = 'on'
     AND OLD.tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'video_season_reel_consents is append-only';
END $$;
CREATE TRIGGER video_season_reel_consents_append_only_trg
  BEFORE UPDATE OR DELETE ON video_season_reel_consents
  FOR EACH ROW EXECUTE FUNCTION video_season_reel_consents_append_only();

-- video_season_reels: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS video_season_reels_tenant_idx ON video_season_reels (tenant_id);
ALTER TABLE video_season_reels ENABLE ROW LEVEL SECURITY;
ALTER TABLE video_season_reels FORCE ROW LEVEL SECURITY;
CREATE POLICY video_season_reels_tenant_isolation ON video_season_reels
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY video_season_reels_migration_bypass ON video_season_reels
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- video_season_reel_consents: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS video_season_reel_consents_tenant_idx ON video_season_reel_consents (tenant_id);
ALTER TABLE video_season_reel_consents ENABLE ROW LEVEL SECURITY;
ALTER TABLE video_season_reel_consents FORCE ROW LEVEL SECURITY;
CREATE POLICY video_season_reel_consents_tenant_isolation ON video_season_reel_consents
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY video_season_reel_consents_migration_bypass ON video_season_reel_consents
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
