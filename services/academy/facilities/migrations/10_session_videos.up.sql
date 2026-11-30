-- facilities: a session's recording filed as its match video (ACA-2831, Cameras 2; board VenueCameras "sees 78% of the
-- pitch"; DPIA venue recorder addendum section 9), behind venue.cameras.available + venue.cameras (both off
-- everywhere). Numbered above c1's 9 (cameras that stream themselves) and every applied version (ACA-2851): land
-- order 22d 6 -> r5 7 -> r6 8 -> c1 9 -> c2 10.
--
-- A camera's pitch marks: the sport's landmarks marked on its own picture (a coach's calibration of a match video that
-- came from this camera), and the share of the pitch they say it sees. Landmark keys and shares of the frame only:
-- never a picture.
ALTER TABLE venue_cameras
  ADD COLUMN pitch_marks jsonb,
  ADD COLUMN pitch_sport text,
  ADD COLUMN pitch_length_m double precision,
  ADD COLUMN pitch_width_m double precision,
  ADD COLUMN pitch_share double precision,
  ADD COLUMN pitch_marked_at timestamptz,
  ADD COLUMN pitch_marked_by uuid,
  ADD CONSTRAINT venue_cameras_pitch_check CHECK (
    (pitch_marks IS NULL) = (pitch_marked_at IS NULL)
    AND (pitch_marks IS NULL OR (pitch_sport IS NOT NULL AND pitch_marked_by IS NOT NULL
      AND pitch_length_m > 0 AND pitch_width_m > 0))
    AND (pitch_share IS NULL OR (pitch_share >= 0 AND pitch_share <= 1))
    AND char_length(coalesce(pitch_sport, '')) <= 40
  );

-- One row per recorded session: where filing it as its match video stands. Ids, words, times and counts only: the
-- camera and recording chosen, the match it became (video analysis' id), why not, and when it is tried again.
CREATE TABLE camera_session_videos (
  id            uuid PRIMARY KEY,                    -- vsv_…
  tenant_id     uuid NOT NULL,
  scope_id      uuid NOT NULL,                       -- the camera's scope (the first camera that recorded it)
  scope_path    ltree NOT NULL,
  event_id      uuid NOT NULL,                       -- the session (evt_…)
  state         text NOT NULL,                       -- waiting | filed | not_a_match | has_video | no_recording | held | gave_up
  reason        text,                                -- a stable word or code, never a message
  camera_id     uuid,                                -- the camera whose recording was chosen
  source        text,                                -- recorder | stream
  files         int NOT NULL,                        -- how many files went into the match video
  pitch_share   double precision,                    -- how much of the pitch that camera sees, when marked
  match_id      uuid,                                -- the match video it became (video analysis' vmt_)
  attempts      int NOT NULL,
  next_try_at   timestamptz,
  decided_at    timestamptz,
  version       int NOT NULL,
  created_at    timestamptz NOT NULL,
  updated_at    timestamptz NOT NULL,
  CONSTRAINT camera_session_videos_event_unique UNIQUE (tenant_id, event_id),
  CONSTRAINT camera_session_videos_state_check CHECK (
    state IN ('waiting', 'filed', 'not_a_match', 'has_video', 'no_recording', 'held', 'gave_up')
  ),
  CONSTRAINT camera_session_videos_source_check CHECK (source IS NULL OR source IN ('recorder', 'stream')),
  CONSTRAINT camera_session_videos_filed_check CHECK (state <> 'filed' OR (match_id IS NOT NULL AND camera_id IS NOT NULL)),
  CONSTRAINT camera_session_videos_words_check CHECK (char_length(coalesce(reason, '')) <= 80),
  CONSTRAINT camera_session_videos_numbers_check CHECK (
    files >= 0 AND attempts >= 0 AND version >= 1 AND (pitch_share IS NULL OR (pitch_share >= 0 AND pitch_share <= 1))
  )
);
CREATE INDEX camera_session_videos_due_idx ON camera_session_videos (tenant_id, state, next_try_at);

-- camera_session_videos: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS camera_session_videos_tenant_idx ON camera_session_videos (tenant_id);
CREATE INDEX IF NOT EXISTS camera_session_videos_scope_path_gist ON camera_session_videos USING GIST (scope_path);
ALTER TABLE camera_session_videos ENABLE ROW LEVEL SECURITY;
ALTER TABLE camera_session_videos FORCE ROW LEVEL SECURITY;
CREATE POLICY camera_session_videos_tenant_isolation ON camera_session_videos
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY camera_session_videos_migration_bypass ON camera_session_videos
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
