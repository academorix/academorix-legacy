-- Video Analytics allowance (owner decision 2026-11-12; AI-OWNER-DECISIONS item 7): a second
-- pool next to the Sidekick credits, metered in VIDEOS, not credits. One video = up to 120
-- minutes of footage; longer footage counts ceil(minutes / 120). Counts and ids only: no footage,
-- no file name, no athlete and no result is stored here.
--
-- ai_video_usage: one row per video job (`ref_id`, the video service's job id), written when the
-- job is accepted (`reserved`), confirmed when it finishes (`settled`) or given back when it fails
-- or is cancelled (`released`, which no longer counts). Order of checks at reserve, under a
-- (tenant, month, video) lock: the academy's own cap (`billing.credits.video.academyCap`, 0 = none)
-- -> the plan's videos this month -> purchased video packs, oldest-expiring first (tenancy).
--   videos         what the footage counts as (ceil(minutes / 120), at least 1)
--   plan_videos    the part paid from the plan's monthly allowance
--   top_up_videos  the part paid from purchased packs (tenancy `video_top_up_spends` by ref)
--
-- ai_credit_alerts gains `pool` (credits | video): the 80% / 100% alerts are sent once per
-- (tenant, month, pool, threshold), each allowance on its own.
--
-- Tenant-owned: RLS ENABLE + FORCE, policy on app.tenant_id (template: @academorix/db tenantTableSql).

CREATE TABLE ai_video_usage (
  id             uuid PRIMARY KEY,
  tenant_id      uuid NOT NULL,
  user_id        uuid NOT NULL,                      -- usr_… (who started the job)
  ref_id         text NOT NULL,                      -- the video job id (vjb_…)
  minutes        integer NOT NULL,
  videos         integer NOT NULL,
  plan_videos    integer NOT NULL,
  top_up_videos  integer NOT NULL,
  status         text NOT NULL,                      -- reserved | settled | released
  release_reason text NULL,                          -- failed | cancelled | unpaid
  created_at     timestamptz NOT NULL,
  settled_at     timestamptz NULL,
  released_at    timestamptz NULL,
  CONSTRAINT ai_video_usage_ref_chk CHECK (length(ref_id) BETWEEN 1 AND 64),
  CONSTRAINT ai_video_usage_minutes_chk CHECK (minutes BETWEEN 1 AND 1440),
  CONSTRAINT ai_video_usage_videos_chk CHECK (
    videos >= 1 AND plan_videos >= 0 AND top_up_videos >= 0 AND plan_videos + top_up_videos = videos
  ),
  CONSTRAINT ai_video_usage_status_chk CHECK (status IN ('reserved', 'settled', 'released')),
  CONSTRAINT ai_video_usage_reason_chk CHECK (
    (status = 'released') = (release_reason IS NOT NULL)
    AND (release_reason IS NULL OR release_reason IN ('failed', 'cancelled', 'unpaid'))
  )
);
CREATE UNIQUE INDEX ai_video_usage_tenant_ref_uidx ON ai_video_usage (tenant_id, ref_id);
CREATE INDEX ai_video_usage_tenant_created_idx ON ai_video_usage (tenant_id, created_at DESC);

ALTER TABLE ai_video_usage ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_video_usage FORCE ROW LEVEL SECURITY;
CREATE POLICY ai_video_usage_tenant_isolation ON ai_video_usage
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY ai_video_usage_migration_bypass ON ai_video_usage
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

ALTER TABLE ai_credit_alerts
  ADD COLUMN pool text NOT NULL DEFAULT 'credits',
  ADD CONSTRAINT ai_credit_alerts_pool_chk CHECK (pool IN ('credits', 'video'));
DROP INDEX ai_credit_alerts_key_uidx;
CREATE UNIQUE INDEX ai_credit_alerts_key_uidx ON ai_credit_alerts (tenant_id, month, pool, threshold);
