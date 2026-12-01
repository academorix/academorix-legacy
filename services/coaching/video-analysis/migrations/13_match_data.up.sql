-- video-analysis: match data for the Vision analytics (ACA-2829; Vision plan sections 3 to 5, 8).
-- Behind the tenant flag video.analysis.matchData (off in production until the Vision pilot's real
-- runner): off, the worker is not asked for it, a result's match data is dropped at ingest and the
-- endpoints answer not_found.
--
-- Positions, times, counts and confidences only: NO frames, images, crops, faces, appearance
-- embeddings or athlete ids. Who a track is stays video_track_identities (a coach confirms, consent
-- decides); an opponent's events keep no track and no receiver (DPIA section 6).
--
-- video_events gains what the analytics need to say about one event. Every column is NULL for an
-- event with none of it (all the events made before, and every one while the flag is off):
--   side                 home | away | unknown: the acting track's team side as the worker read it
--                        (the service turns it into ours / theirs with the match's team_side)
--   period               the half / quarter the event falls in (video_match_periods.idx)
--   receiver_track_id    a pass's receiver: one of OUR tracks, never an opponent; cleared when the
--                        receiving track is excluded or its athlete's consent is withdrawn
--   end_x_m, end_y_m     where a pass went (both or neither)
--   direction            forward | backward | lateral against the passer's team's attacking way
--   outcome              a pass: complete | incomplete; a set piece: retained | lost | shot
--   set_piece            corner | free_kick | throw_in | penalty | goal_kick | kick_off
--   pressers             a press: how many players closed the carrier down
--   detail_confidence    the confidence of the fields above (the event's own is `confidence`)
-- A press and a set piece are heuristic guesses stored below the family floor (domain
-- VIDEO_HEURISTIC_MAX_CONFIDENCE) and listed for a coach's check.
ALTER TABLE video_events
  ADD COLUMN side               text NULL,
  ADD COLUMN period             integer NULL,
  ADD COLUMN receiver_track_id  text NULL,
  ADD COLUMN end_x_m            double precision NULL,
  ADD COLUMN end_y_m            double precision NULL,
  ADD COLUMN direction          text NULL,
  ADD COLUMN outcome            text NULL,
  ADD COLUMN set_piece          text NULL,
  ADD COLUMN pressers           integer NULL,
  ADD COLUMN detail_confidence  double precision NULL;

ALTER TABLE video_events
  ADD CONSTRAINT video_events_side_chk CHECK (side IS NULL OR side IN ('home', 'away', 'unknown')),
  ADD CONSTRAINT video_events_period_chk CHECK (period IS NULL OR period BETWEEN 1 AND 8),
  ADD CONSTRAINT video_events_end_chk CHECK ((end_x_m IS NULL) = (end_y_m IS NULL)),
  ADD CONSTRAINT video_events_direction_chk
    CHECK (direction IS NULL OR direction IN ('forward', 'backward', 'lateral')),
  ADD CONSTRAINT video_events_outcome_chk
    CHECK (outcome IS NULL OR outcome IN ('complete', 'incomplete', 'retained', 'lost', 'shot')),
  ADD CONSTRAINT video_events_set_piece_chk
    CHECK (set_piece IS NULL OR set_piece IN ('corner', 'free_kick', 'throw_in', 'penalty', 'goal_kick', 'kick_off')),
  ADD CONSTRAINT video_events_pressers_chk CHECK (pressers IS NULL OR pressers BETWEEN 1 AND 11),
  ADD CONSTRAINT video_events_detail_chk
    CHECK (detail_confidence IS NULL OR (detail_confidence >= 0 AND detail_confidence <= 1));

-- The timeline reads a match's events by kind (set pieces, presses) and by period.
CREATE INDEX video_events_period_idx ON video_events (match_id, period) WHERE period IS NOT NULL;

-- A match's periods (halves, quarters) in video time. `source`: coach (a coach's marks, or the
-- marks the worker was told) | detected (the worker found the break in the tracking, with its
-- confidence; a coach confirms it by marking the periods themselves).
CREATE TABLE video_match_periods (
  id          uuid PRIMARY KEY,                      -- vmp_…
  tenant_id   uuid NOT NULL,
  match_id    uuid NOT NULL REFERENCES video_matches (id) ON DELETE CASCADE,
  idx         integer NOT NULL,                      -- 1-based, in order
  start_ms    integer NOT NULL,
  end_ms      integer NOT NULL,
  source      text NOT NULL,
  confidence  double precision NOT NULL,
  set_by      uuid NULL,                             -- usr_… the coach who marked it
  set_at      timestamptz NULL,
  CONSTRAINT video_match_periods_idx_chk CHECK (idx BETWEEN 1 AND 8),
  CONSTRAINT video_match_periods_span_chk CHECK (start_ms >= 0 AND end_ms > start_ms),
  CONSTRAINT video_match_periods_source_chk CHECK (source IN ('coach', 'detected')),
  CONSTRAINT video_match_periods_conf_chk CHECK (confidence >= 0 AND confidence <= 1)
);
CREATE UNIQUE INDEX video_match_periods_uidx ON video_match_periods (match_id, idx);

-- Per-player numbers per period (period 1..8) and for the whole match (period 0). Our side's tracks
-- only. These are the pipeline's own analytics data: NOT development readings (video_player_metrics
-- is the table whose numbers a coach approves into development), so none of them ever leaves here.
CREATE TABLE video_period_metrics (
  id          uuid PRIMARY KEY,                      -- vpq_…
  tenant_id   uuid NOT NULL,
  match_id    uuid NOT NULL REFERENCES video_matches (id) ON DELETE CASCADE,
  job_id      uuid NOT NULL,                         -- vjb_…
  track_id    text NOT NULL,
  period      integer NOT NULL,
  metric      text NOT NULL,                         -- a VIDEO_PERIOD_METRICS key (unit in the key)
  value       double precision NOT NULL,
  confidence  double precision NOT NULL,
  CONSTRAINT video_period_metrics_period_chk CHECK (period BETWEEN 0 AND 8),
  CONSTRAINT video_period_metrics_conf_chk CHECK (confidence >= 0 AND confidence <= 1)
);
CREATE UNIQUE INDEX video_period_metrics_uidx
  ON video_period_metrics (match_id, track_id, period, metric);

-- Coach tags: a name (or a sport's preset key) and a theme colour, once per academy and sport. The
-- label is the coach's own text; it is never sent to a notification, an analytic or a model.
CREATE TABLE video_tags (
  id          uuid PRIMARY KEY,                      -- vtg_…
  tenant_id   uuid NOT NULL,
  sport_key   text NOT NULL,
  preset_key  text NULL,                             -- a sportMatchData(sport).tagPresets key
  name        text NULL,                             -- 1..40 plain characters
  colour      text NOT NULL,
  created_by  uuid NOT NULL,                         -- usr_…
  created_at  timestamptz NOT NULL,
  archived_at timestamptz NULL,
  CONSTRAINT video_tags_label_chk CHECK (preset_key IS NOT NULL OR name IS NOT NULL),
  CONSTRAINT video_tags_name_chk CHECK (name IS NULL OR char_length(name) BETWEEN 1 AND 40),
  CONSTRAINT video_tags_colour_chk
    CHECK (colour IN ('default', 'accent', 'success', 'warning', 'danger'))
);
CREATE UNIQUE INDEX video_tags_name_uidx
  ON video_tags (tenant_id, sport_key, lower(name)) WHERE name IS NOT NULL AND archived_at IS NULL;
CREATE UNIQUE INDEX video_tags_preset_uidx
  ON video_tags (tenant_id, sport_key, preset_key) WHERE preset_key IS NOT NULL AND archived_at IS NULL;

-- A tag put on a moment of a match: a clip window (1..60 s from t_ms), optionally on an event and
-- on one of OUR tracks, with a short note. The track is cleared when its athlete's consent is
-- withdrawn or the track is excluded at approval. A mark is a time reference into the match video
-- (kept 30 days): it holds no frame and no URL.
CREATE TABLE video_tag_marks (
  id           uuid PRIMARY KEY,                     -- vtm_…
  tenant_id    uuid NOT NULL,
  match_id     uuid NOT NULL REFERENCES video_matches (id) ON DELETE CASCADE,
  tag_id       uuid NOT NULL REFERENCES video_tags (id) ON DELETE CASCADE,
  t_ms         integer NOT NULL,
  duration_ms  integer NOT NULL,
  event_id     uuid NULL REFERENCES video_events (id) ON DELETE SET NULL,
  track_id     text NULL,
  note         text NULL,
  created_by   uuid NOT NULL,                        -- usr_…
  created_at   timestamptz NOT NULL,
  CONSTRAINT video_tag_marks_window_chk
    CHECK (t_ms >= 0 AND duration_ms BETWEEN 1000 AND 60000),
  CONSTRAINT video_tag_marks_note_chk CHECK (note IS NULL OR char_length(note) <= 200)
);
CREATE INDEX video_tag_marks_match_idx ON video_tag_marks (match_id, t_ms);
CREATE INDEX video_tag_marks_tag_idx ON video_tag_marks (tag_id);

-- A coach's playlist of tagged moments of one match, in order, with an optional note per item.
-- Coach only: nothing here is shared with a family (a family sees a reel a coach approved through
-- the highlights flow, never a playlist).
CREATE TABLE video_playlists (
  id          uuid PRIMARY KEY,                      -- vpl_…
  tenant_id   uuid NOT NULL,
  match_id    uuid NOT NULL REFERENCES video_matches (id) ON DELETE CASCADE,
  title       text NOT NULL,
  note        text NULL,
  created_by  uuid NOT NULL,                         -- usr_…
  created_at  timestamptz NOT NULL,
  updated_at  timestamptz NOT NULL,
  CONSTRAINT video_playlists_title_chk CHECK (char_length(title) BETWEEN 1 AND 60),
  CONSTRAINT video_playlists_note_chk CHECK (note IS NULL OR char_length(note) <= 200)
);
CREATE INDEX video_playlists_match_idx ON video_playlists (match_id);

CREATE TABLE video_playlist_items (
  id           uuid PRIMARY KEY,                     -- vpi_…
  tenant_id    uuid NOT NULL,
  playlist_id  uuid NOT NULL REFERENCES video_playlists (id) ON DELETE CASCADE,
  mark_id      uuid NOT NULL REFERENCES video_tag_marks (id) ON DELETE CASCADE,
  position     integer NOT NULL,
  note         text NULL,
  CONSTRAINT video_playlist_items_pos_chk CHECK (position >= 0),
  CONSTRAINT video_playlist_items_note_chk CHECK (note IS NULL OR char_length(note) <= 200)
);
CREATE UNIQUE INDEX video_playlist_items_mark_uidx ON video_playlist_items (playlist_id, mark_id);
CREATE INDEX video_playlist_items_order_idx ON video_playlist_items (playlist_id, position);

-- RLS (tenantTableSql): every new table is tenant-owned.
CREATE INDEX IF NOT EXISTS video_match_periods_tenant_idx ON video_match_periods (tenant_id);
ALTER TABLE video_match_periods ENABLE ROW LEVEL SECURITY;
ALTER TABLE video_match_periods FORCE ROW LEVEL SECURITY;
CREATE POLICY video_match_periods_tenant_isolation ON video_match_periods
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY video_match_periods_migration_bypass ON video_match_periods
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

CREATE INDEX IF NOT EXISTS video_period_metrics_tenant_idx ON video_period_metrics (tenant_id);
ALTER TABLE video_period_metrics ENABLE ROW LEVEL SECURITY;
ALTER TABLE video_period_metrics FORCE ROW LEVEL SECURITY;
CREATE POLICY video_period_metrics_tenant_isolation ON video_period_metrics
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY video_period_metrics_migration_bypass ON video_period_metrics
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

CREATE INDEX IF NOT EXISTS video_tags_tenant_idx ON video_tags (tenant_id);
ALTER TABLE video_tags ENABLE ROW LEVEL SECURITY;
ALTER TABLE video_tags FORCE ROW LEVEL SECURITY;
CREATE POLICY video_tags_tenant_isolation ON video_tags
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY video_tags_migration_bypass ON video_tags
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

CREATE INDEX IF NOT EXISTS video_tag_marks_tenant_idx ON video_tag_marks (tenant_id);
ALTER TABLE video_tag_marks ENABLE ROW LEVEL SECURITY;
ALTER TABLE video_tag_marks FORCE ROW LEVEL SECURITY;
CREATE POLICY video_tag_marks_tenant_isolation ON video_tag_marks
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY video_tag_marks_migration_bypass ON video_tag_marks
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

CREATE INDEX IF NOT EXISTS video_playlists_tenant_idx ON video_playlists (tenant_id);
ALTER TABLE video_playlists ENABLE ROW LEVEL SECURITY;
ALTER TABLE video_playlists FORCE ROW LEVEL SECURITY;
CREATE POLICY video_playlists_tenant_isolation ON video_playlists
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY video_playlists_migration_bypass ON video_playlists
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

CREATE INDEX IF NOT EXISTS video_playlist_items_tenant_idx ON video_playlist_items (tenant_id);
ALTER TABLE video_playlist_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE video_playlist_items FORCE ROW LEVEL SECURITY;
CREATE POLICY video_playlist_items_tenant_isolation ON video_playlist_items
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY video_playlist_items_migration_bypass ON video_playlist_items
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
