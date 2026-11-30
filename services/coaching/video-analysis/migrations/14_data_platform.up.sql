-- video-analysis: the Vision data platform (ACA-2834, ADR 0080; Vision plan section 5). Behind the
-- tenant flag video.analysis.dataPlatform (off in production): off, no tracking file is kept, no
-- tracking job runs, nothing here is written and the endpoints answer not_found.
--
-- Numbers, track ids, counts, short texts and one TEXT vector per search entry: NO frame, image, crop,
-- face or image embedding, ever (DPIA). The tracking file itself (positions per frame) is a file slot
-- in platform files (`video_tracking`); this database keeps only where it is and what it may still hold.

-- pgvector: the HNSW index of the search entries (text only, decision 6).
CREATE EXTENSION IF NOT EXISTS vector;

-- A new kind of remote job: `tracking` (recompute or rewrite from the tracking file, the Doha CPU job
-- only). It works on one match, like a match and a highlight cut.
ALTER TABLE video_jobs DROP CONSTRAINT video_jobs_kind_chk;
ALTER TABLE video_jobs DROP CONSTRAINT video_jobs_kind_match_chk;
ALTER TABLE video_jobs
  ADD CONSTRAINT video_jobs_kind_chk
    CHECK (kind IN ('match', 'highlights', 'skills', 'trial_analysis', 'trial_clips', 'blur', 'tracking')),
  ADD CONSTRAINT video_jobs_kind_match_chk
    CHECK (kind = 'blur' OR (kind IN ('match', 'highlights', 'tracking')) = (match_id IS NOT NULL));

-- One match's tracking file: which file slot holds it, what it holds and what must leave it.
--   state            stored | rewrite_pending | deleted
--   track_ids        the track ids the file holds now (from the last job that read or wrote it)
--   drop_tracks      tracks that must leave the file (approval's exclusions, a withdrawal): while any
--                    is listed the file is read by nobody but the rewrite
--   rewrite_due_at   past it, a rewrite still pending deletes the whole file (fail closed)
--   expires_at       the match's raw video retention: the file goes with it
CREATE TABLE video_tracking_stores (
  id                 uuid PRIMARY KEY,                    -- vtf_…
  tenant_id          uuid NOT NULL,
  match_id           uuid NOT NULL REFERENCES video_matches (id) ON DELETE CASCADE,
  file_id            uuid NULL,                           -- fil_… the `video_tracking` slot
  source_job_id      uuid NOT NULL,                       -- vjb_… the match job that wrote it
  state              text NOT NULL,
  row_count          bigint NULL,
  size_bytes         bigint NULL,
  track_ids          text[] NOT NULL DEFAULT '{}',
  drop_tracks        text[] NOT NULL DEFAULT '{}',
  rewrite_job_id     uuid NULL,                           -- vjb_…
  rewrite_attempts   integer NOT NULL DEFAULT 0,
  rewrite_due_at     timestamptz NULL,
  recompute_wanted   boolean NOT NULL DEFAULT false,
  recompute_job_id   uuid NULL,                           -- vjb_…
  recompute_attempts integer NOT NULL DEFAULT 0,
  recomputed_at      timestamptz NULL,
  expires_at         timestamptz NOT NULL,
  deleted_reason     text NULL,
  created_at         timestamptz NOT NULL,
  updated_at         timestamptz NOT NULL,
  CONSTRAINT video_tracking_stores_state_chk
    CHECK (state IN ('stored', 'rewrite_pending', 'deleted')),
  CONSTRAINT video_tracking_stores_file_chk CHECK ((state = 'deleted') = (file_id IS NULL)),
  CONSTRAINT video_tracking_stores_pending_chk
    CHECK ((state = 'rewrite_pending') = (cardinality(drop_tracks) > 0 AND rewrite_due_at IS NOT NULL)),
  CONSTRAINT video_tracking_stores_reason_chk
    CHECK (deleted_reason IS NULL OR deleted_reason IN
      ('retention', 'rewrite_unavailable', 'rewrite_overdue', 'rewrite_failed', 'replaced', 'flag_off')),
  CONSTRAINT video_tracking_stores_attempts_chk
    CHECK (rewrite_attempts BETWEEN 0 AND 10 AND recompute_attempts BETWEEN 0 AND 10)
);
CREATE UNIQUE INDEX video_tracking_stores_match_uidx ON video_tracking_stores (match_id);
CREATE INDEX video_tracking_stores_due_idx ON video_tracking_stores (state, rewrite_due_at);

-- Per-player numbers per 5-minute window of a match (our side's tracks only), from a recompute:
--   source   worker (the Doha CPU job read the tracking file) | sample (the shared fake results)
CREATE TABLE video_window_metrics (
  id          uuid PRIMARY KEY,                        -- vwm_…
  tenant_id   uuid NOT NULL,
  match_id    uuid NOT NULL REFERENCES video_matches (id) ON DELETE CASCADE,
  job_id      uuid NULL,                               -- vjb_… the tracking job (null: sample)
  track_id    text NOT NULL,
  start_ms    integer NOT NULL,
  metric      text NOT NULL,
  value       double precision NOT NULL,
  confidence  double precision NOT NULL,
  source      text NOT NULL,
  CONSTRAINT video_window_metrics_start_chk CHECK (start_ms >= 0),
  CONSTRAINT video_window_metrics_conf_chk CHECK (confidence >= 0 AND confidence <= 1),
  CONSTRAINT video_window_metrics_source_chk CHECK (source IN ('worker', 'sample'))
);
CREATE UNIQUE INDEX video_window_metrics_uidx
  ON video_window_metrics (match_id, track_id, start_ms, metric);

-- Pass network edges: completed passes from one of our tracks to another, per period (0 = match).
CREATE TABLE video_pass_edges (
  id             uuid PRIMARY KEY,                     -- vpe_…
  tenant_id      uuid NOT NULL,
  match_id       uuid NOT NULL REFERENCES video_matches (id) ON DELETE CASCADE,
  job_id         uuid NULL,
  from_track_id  text NOT NULL,
  to_track_id    text NOT NULL,
  period         integer NOT NULL,
  pass_count     integer NOT NULL,
  source         text NOT NULL,
  CONSTRAINT video_pass_edges_period_chk CHECK (period BETWEEN 0 AND 8),
  CONSTRAINT video_pass_edges_count_chk CHECK (pass_count >= 1),
  CONSTRAINT video_pass_edges_self_chk CHECK (from_track_id <> to_track_id),
  CONSTRAINT video_pass_edges_source_chk CHECK (source IN ('worker', 'sample'))
);
CREATE UNIQUE INDEX video_pass_edges_uidx
  ON video_pass_edges (match_id, from_track_id, to_track_id, period);

-- Who played with whom: seconds two of our tracks were on the pitch together, per period.
CREATE TABLE video_together_edges (
  id          uuid PRIMARY KEY,                        -- vwe_…
  tenant_id   uuid NOT NULL,
  match_id    uuid NOT NULL REFERENCES video_matches (id) ON DELETE CASCADE,
  job_id      uuid NULL,
  a_track_id  text NOT NULL,
  b_track_id  text NOT NULL,
  period      integer NOT NULL,
  seconds     integer NOT NULL,
  source      text NOT NULL,
  CONSTRAINT video_together_edges_period_chk CHECK (period BETWEEN 0 AND 8),
  CONSTRAINT video_together_edges_order_chk CHECK (a_track_id < b_track_id),
  CONSTRAINT video_together_edges_seconds_chk CHECK (seconds >= 1),
  CONSTRAINT video_together_edges_source_chk CHECK (source IN ('worker', 'sample'))
);
CREATE UNIQUE INDEX video_together_edges_uidx
  ON video_together_edges (match_id, a_track_id, b_track_id, period);

-- Pass-network numbers, computed in the worker: per track (track_id set) or for the team (null).
CREATE TABLE video_network_metrics (
  id          uuid PRIMARY KEY,                        -- vnm_…
  tenant_id   uuid NOT NULL,
  match_id    uuid NOT NULL REFERENCES video_matches (id) ON DELETE CASCADE,
  job_id      uuid NULL,
  track_id    text NULL,
  period      integer NOT NULL,
  metric      text NOT NULL,
  value       double precision NOT NULL,
  source      text NOT NULL,
  CONSTRAINT video_network_metrics_period_chk CHECK (period BETWEEN 0 AND 8),
  CONSTRAINT video_network_metrics_source_chk CHECK (source IN ('worker', 'sample'))
);
CREATE UNIQUE INDEX video_network_metrics_uidx
  ON video_network_metrics (match_id, COALESCE(track_id, ''), period, metric);

-- Aggregates (decision 4), refreshed per approved match. Player rows: linked, consented athletes only.
-- `sample`: the match was analysed by the demo engine (kept apart in the season rows).
CREATE TABLE video_agg_player_match (
  id          uuid PRIMARY KEY,                        -- vag_…
  tenant_id   uuid NOT NULL,
  match_id    uuid NOT NULL REFERENCES video_matches (id) ON DELETE CASCADE,
  team_id     uuid NOT NULL,
  season_key  text NOT NULL,
  athlete_id  uuid NOT NULL,
  sample      boolean NOT NULL,
  period      integer NOT NULL,
  metric      text NOT NULL,
  value       double precision NOT NULL,
  confidence  double precision NOT NULL,
  refreshed_at timestamptz NOT NULL,
  CONSTRAINT video_agg_player_match_period_chk CHECK (period BETWEEN 0 AND 8),
  CONSTRAINT video_agg_player_match_conf_chk CHECK (confidence >= 0 AND confidence <= 1)
);
CREATE UNIQUE INDEX video_agg_player_match_uidx
  ON video_agg_player_match (match_id, athlete_id, period, metric);
CREATE INDEX video_agg_player_match_athlete_idx
  ON video_agg_player_match (tenant_id, athlete_id, season_key);
CREATE INDEX video_agg_player_match_team_idx
  ON video_agg_player_match (tenant_id, team_id, season_key);

CREATE TABLE video_agg_player_window (
  id          uuid PRIMARY KEY,                        -- vaw_…
  tenant_id   uuid NOT NULL,
  match_id    uuid NOT NULL REFERENCES video_matches (id) ON DELETE CASCADE,
  team_id     uuid NOT NULL,
  season_key  text NOT NULL,
  athlete_id  uuid NOT NULL,
  sample      boolean NOT NULL,
  start_ms    integer NOT NULL,
  metric      text NOT NULL,
  value       double precision NOT NULL,
  confidence  double precision NOT NULL,
  refreshed_at timestamptz NOT NULL,
  CONSTRAINT video_agg_player_window_start_chk CHECK (start_ms >= 0),
  CONSTRAINT video_agg_player_window_conf_chk CHECK (confidence >= 0 AND confidence <= 1)
);
CREATE UNIQUE INDEX video_agg_player_window_uidx
  ON video_agg_player_window (match_id, athlete_id, start_ms, metric);
CREATE INDEX video_agg_player_window_athlete_idx
  ON video_agg_player_window (tenant_id, athlete_id, season_key);

CREATE TABLE video_agg_team_match (
  id          uuid PRIMARY KEY,                        -- vaq_…
  tenant_id   uuid NOT NULL,
  match_id    uuid NOT NULL REFERENCES video_matches (id) ON DELETE CASCADE,
  team_id     uuid NOT NULL,
  season_key  text NOT NULL,
  sample      boolean NOT NULL,
  period      integer NOT NULL,
  metric      text NOT NULL,
  value       double precision NOT NULL,
  players     integer NOT NULL,                        -- how many measured players it sums
  refreshed_at timestamptz NOT NULL,
  CONSTRAINT video_agg_team_match_period_chk CHECK (period BETWEEN 0 AND 8),
  CONSTRAINT video_agg_team_match_players_chk CHECK (players >= 0)
);
CREATE UNIQUE INDEX video_agg_team_match_uidx ON video_agg_team_match (match_id, period, metric);
CREATE INDEX video_agg_team_match_team_idx ON video_agg_team_match (tenant_id, team_id, season_key);

-- A season's figure for a player (athlete_id set) or the team (null), whole matches only.
CREATE TABLE video_agg_season (
  id          uuid PRIMARY KEY,                        -- vas_…
  tenant_id   uuid NOT NULL,
  season_key  text NOT NULL,
  team_id     uuid NOT NULL,
  athlete_id  uuid NULL,
  sample      boolean NOT NULL,
  metric      text NOT NULL,
  matches     integer NOT NULL,
  total       double precision NOT NULL,
  best        double precision NOT NULL,
  average     double precision NOT NULL,
  refreshed_at timestamptz NOT NULL,
  CONSTRAINT video_agg_season_matches_chk CHECK (matches >= 1)
);
CREATE UNIQUE INDEX video_agg_season_uidx ON video_agg_season
  (tenant_id, season_key, team_id, COALESCE(athlete_id, '00000000-0000-0000-0000-000000000000'::uuid), sample, metric);
CREATE INDEX video_agg_season_athlete_idx ON video_agg_season (tenant_id, athlete_id, season_key);

-- Text search (decision 6): one short text per event, tagged moment, playlist and playlist item, and
-- its TEXT vector (hash-256-v1, made in-process: no model, no transfer). Never an image or a face.
--   source_kind  event | tag_mark | playlist | playlist_item
--   athlete_id   the athlete our track was linked to when indexed (null: nobody): erased with them
CREATE TABLE video_search_entries (
  id              uuid PRIMARY KEY,                    -- vse_…
  tenant_id       uuid NOT NULL,
  match_id        uuid NOT NULL REFERENCES video_matches (id) ON DELETE CASCADE,
  team_id         uuid NOT NULL,
  source_kind     text NOT NULL,
  source_id       text NOT NULL,                       -- the public id of the event, mark, playlist or item
  t_ms            integer NOT NULL,
  duration_ms     integer NOT NULL,
  track_id        text NULL,
  athlete_id      uuid NULL,
  body            text NOT NULL,
  embedder        text NOT NULL,
  text_embedding  vector(256) NOT NULL,
  created_at      timestamptz NOT NULL,
  CONSTRAINT video_search_entries_kind_chk
    CHECK (source_kind IN ('event', 'tag_mark', 'playlist', 'playlist_item')),
  CONSTRAINT video_search_entries_window_chk CHECK (t_ms >= 0 AND duration_ms BETWEEN 0 AND 600000),
  CONSTRAINT video_search_entries_body_chk CHECK (char_length(body) BETWEEN 1 AND 600),
  CONSTRAINT video_search_entries_embedder_chk CHECK (embedder = 'hash-256-v1')
);
CREATE UNIQUE INDEX video_search_entries_source_uidx
  ON video_search_entries (source_kind, source_id);
CREATE INDEX video_search_entries_team_idx ON video_search_entries (tenant_id, team_id);
CREATE INDEX video_search_entries_match_idx ON video_search_entries (match_id);
CREATE INDEX video_search_entries_athlete_idx ON video_search_entries (athlete_id) WHERE athlete_id IS NOT NULL;
CREATE INDEX video_search_entries_hnsw
  ON video_search_entries USING hnsw (text_embedding vector_cosine_ops) WITH (m = 16, ef_construction = 64);

-- RLS (tenantTableSql): every new table is tenant-owned.
CREATE INDEX IF NOT EXISTS video_tracking_stores_tenant_idx ON video_tracking_stores (tenant_id);
ALTER TABLE video_tracking_stores ENABLE ROW LEVEL SECURITY;
ALTER TABLE video_tracking_stores FORCE ROW LEVEL SECURITY;
CREATE POLICY video_tracking_stores_tenant_isolation ON video_tracking_stores
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY video_tracking_stores_migration_bypass ON video_tracking_stores
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

CREATE INDEX IF NOT EXISTS video_window_metrics_tenant_idx ON video_window_metrics (tenant_id);
ALTER TABLE video_window_metrics ENABLE ROW LEVEL SECURITY;
ALTER TABLE video_window_metrics FORCE ROW LEVEL SECURITY;
CREATE POLICY video_window_metrics_tenant_isolation ON video_window_metrics
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY video_window_metrics_migration_bypass ON video_window_metrics
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

CREATE INDEX IF NOT EXISTS video_pass_edges_tenant_idx ON video_pass_edges (tenant_id);
ALTER TABLE video_pass_edges ENABLE ROW LEVEL SECURITY;
ALTER TABLE video_pass_edges FORCE ROW LEVEL SECURITY;
CREATE POLICY video_pass_edges_tenant_isolation ON video_pass_edges
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY video_pass_edges_migration_bypass ON video_pass_edges
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

CREATE INDEX IF NOT EXISTS video_together_edges_tenant_idx ON video_together_edges (tenant_id);
ALTER TABLE video_together_edges ENABLE ROW LEVEL SECURITY;
ALTER TABLE video_together_edges FORCE ROW LEVEL SECURITY;
CREATE POLICY video_together_edges_tenant_isolation ON video_together_edges
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY video_together_edges_migration_bypass ON video_together_edges
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

CREATE INDEX IF NOT EXISTS video_network_metrics_tenant_idx ON video_network_metrics (tenant_id);
ALTER TABLE video_network_metrics ENABLE ROW LEVEL SECURITY;
ALTER TABLE video_network_metrics FORCE ROW LEVEL SECURITY;
CREATE POLICY video_network_metrics_tenant_isolation ON video_network_metrics
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY video_network_metrics_migration_bypass ON video_network_metrics
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

CREATE INDEX IF NOT EXISTS video_agg_player_match_tenant_idx ON video_agg_player_match (tenant_id);
ALTER TABLE video_agg_player_match ENABLE ROW LEVEL SECURITY;
ALTER TABLE video_agg_player_match FORCE ROW LEVEL SECURITY;
CREATE POLICY video_agg_player_match_tenant_isolation ON video_agg_player_match
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY video_agg_player_match_migration_bypass ON video_agg_player_match
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

CREATE INDEX IF NOT EXISTS video_agg_player_window_tenant_idx ON video_agg_player_window (tenant_id);
ALTER TABLE video_agg_player_window ENABLE ROW LEVEL SECURITY;
ALTER TABLE video_agg_player_window FORCE ROW LEVEL SECURITY;
CREATE POLICY video_agg_player_window_tenant_isolation ON video_agg_player_window
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY video_agg_player_window_migration_bypass ON video_agg_player_window
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

CREATE INDEX IF NOT EXISTS video_agg_team_match_tenant_idx ON video_agg_team_match (tenant_id);
ALTER TABLE video_agg_team_match ENABLE ROW LEVEL SECURITY;
ALTER TABLE video_agg_team_match FORCE ROW LEVEL SECURITY;
CREATE POLICY video_agg_team_match_tenant_isolation ON video_agg_team_match
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY video_agg_team_match_migration_bypass ON video_agg_team_match
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

CREATE INDEX IF NOT EXISTS video_agg_season_tenant_idx ON video_agg_season (tenant_id);
ALTER TABLE video_agg_season ENABLE ROW LEVEL SECURITY;
ALTER TABLE video_agg_season FORCE ROW LEVEL SECURITY;
CREATE POLICY video_agg_season_tenant_isolation ON video_agg_season
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY video_agg_season_migration_bypass ON video_agg_season
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

CREATE INDEX IF NOT EXISTS video_search_entries_tenant_idx ON video_search_entries (tenant_id);
ALTER TABLE video_search_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE video_search_entries FORCE ROW LEVEL SECURITY;
CREATE POLICY video_search_entries_tenant_isolation ON video_search_entries
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY video_search_entries_migration_bypass ON video_search_entries
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
