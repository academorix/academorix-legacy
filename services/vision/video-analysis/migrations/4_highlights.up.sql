-- Player highlight reels (AI scope wave 2, flag video.highlights; renumbered from 30 at the merge).
-- After a coach approves a match analysis, one reel per confirmed, video-consented player of our
-- side: clips around their moments, cut from the private raw video by the clip step, everyone
-- not confirmed to a consented athlete blurred. A coach approves each reel (single-use approval)
-- before the player's family sees it.
-- Structured rows only: NO video, frames, images, crops or face data in the database. Clips and
-- reels are private file slots in services/platform/files (`highlight_clip` / `highlight_reel`,
-- referenced by file id, never a URL), signed only through this service.
-- `video_highlight_people` records who is featured in or left visible in a reel, so a consent
-- withdrawal of any of them withdraws the reel (its files deleted).
-- Tenant isolation: every table is tenant-owned (RLS ENABLE + FORCE, policy on app.tenant_id).

CREATE TABLE video_highlight_reels (
  id               uuid PRIMARY KEY,                 -- vhr_…
  tenant_id        uuid NOT NULL,
  match_id         uuid NOT NULL REFERENCES video_matches (id) ON DELETE CASCADE,
  athlete_id       uuid NOT NULL,                    -- ath_… the featured player (video-consented)
  track_id         text NOT NULL,                    -- their confirmed track (t2 …)
  status           text NOT NULL,                    -- cutting | pending_approval | approved | rejected | withdrawn | failed
  runner           text NOT NULL,                    -- fake (the only runner before the video DPIA) | batch
  reel_file_id     uuid NULL,                        -- file_… the joined reel (highlight_reel slot)
  clip_count       integer NOT NULL DEFAULT 0,
  duration_ms      integer NOT NULL DEFAULT 0,
  blurred_tracks   integer NOT NULL DEFAULT 0,       -- people blurred across the clips (tracks + untracked)
  version          integer NOT NULL DEFAULT 1,       -- bumped on every change; an approval binds to it
  error_code       text NULL,                        -- a stable code, never a stack or a frame
  created_by       uuid NOT NULL,                    -- usr_… the coach whose approval started it
  created_at       timestamptz NOT NULL,
  decided_by       uuid NULL,                        -- usr_… the coach who approved / rejected
  decided_at       timestamptz NULL,
  retention_until  timestamptz NULL,                 -- the season's end (or a year): then deleted
  CONSTRAINT video_highlight_reels_status_chk CHECK (status IN
    ('cutting', 'pending_approval', 'approved', 'rejected', 'withdrawn', 'failed')),
  CONSTRAINT video_highlight_reels_counts_chk
    CHECK (clip_count >= 0 AND duration_ms >= 0 AND blurred_tracks >= 0 AND version >= 1)
);
CREATE UNIQUE INDEX video_highlight_reels_live_uidx ON video_highlight_reels (match_id, athlete_id)
  WHERE status IN ('cutting', 'pending_approval', 'approved');
CREATE INDEX video_highlight_reels_status_idx ON video_highlight_reels (tenant_id, status);
CREATE INDEX video_highlight_reels_retention_idx ON video_highlight_reels (retention_until)
  WHERE status = 'approved';

CREATE TABLE video_highlight_clips (
  id                  uuid PRIMARY KEY,              -- vhc_…
  tenant_id           uuid NOT NULL,
  reel_id             uuid NOT NULL REFERENCES video_highlight_reels (id) ON DELETE CASCADE,
  ord                 integer NOT NULL,              -- order in the reel (match order)
  kind                text NOT NULL,                 -- goal | save | shot | touch | run
  event_t_ms          integer NOT NULL,
  start_ms            integer NOT NULL,
  end_ms              integer NOT NULL,
  file_id             uuid NULL,                     -- file_… the blurred clip (highlight_clip slot)
  blurred_tracks      integer NOT NULL DEFAULT 0,
  untracked_blurred   integer NOT NULL DEFAULT 0,
  whole_blurs         integer NOT NULL DEFAULT 0,    -- moments without boxes, blurred whole
  CONSTRAINT video_highlight_clips_kind_chk CHECK (kind IN ('goal', 'save', 'shot', 'touch', 'run')),
  CONSTRAINT video_highlight_clips_window_chk CHECK (start_ms >= 0 AND end_ms > start_ms)
);
CREATE INDEX video_highlight_clips_reel_idx ON video_highlight_clips (reel_id, ord);

CREATE TABLE video_highlight_people (
  id          uuid PRIMARY KEY,                      -- vhp_…
  tenant_id   uuid NOT NULL,
  reel_id     uuid NOT NULL REFERENCES video_highlight_reels (id) ON DELETE CASCADE,
  athlete_id  uuid NOT NULL,                         -- ath_… featured, or left visible (consented)
  role        text NOT NULL,                         -- featured | visible
  CONSTRAINT video_highlight_people_role_chk CHECK (role IN ('featured', 'visible'))
);
CREATE UNIQUE INDEX video_highlight_people_uidx ON video_highlight_people (reel_id, athlete_id);
CREATE INDEX video_highlight_people_athlete_idx ON video_highlight_people (tenant_id, athlete_id);

-- video_highlight_reels: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS video_highlight_reels_tenant_idx ON video_highlight_reels (tenant_id);
ALTER TABLE video_highlight_reels ENABLE ROW LEVEL SECURITY;
ALTER TABLE video_highlight_reels FORCE ROW LEVEL SECURITY;
CREATE POLICY video_highlight_reels_tenant_isolation ON video_highlight_reels
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY video_highlight_reels_migration_bypass ON video_highlight_reels
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- video_highlight_clips: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS video_highlight_clips_tenant_idx ON video_highlight_clips (tenant_id);
ALTER TABLE video_highlight_clips ENABLE ROW LEVEL SECURITY;
ALTER TABLE video_highlight_clips FORCE ROW LEVEL SECURITY;
CREATE POLICY video_highlight_clips_tenant_isolation ON video_highlight_clips
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY video_highlight_clips_migration_bypass ON video_highlight_clips
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- video_highlight_people: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS video_highlight_people_tenant_idx ON video_highlight_people (tenant_id);
ALTER TABLE video_highlight_people ENABLE ROW LEVEL SECURITY;
ALTER TABLE video_highlight_people FORCE ROW LEVEL SECURITY;
CREATE POLICY video_highlight_people_tenant_isolation ON video_highlight_people
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY video_highlight_people_migration_bypass ON video_highlight_people
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
