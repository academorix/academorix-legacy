-- video-allowance (ACA-2797): the Video Analytics usage ledger carved out of platform/ai.
--
-- A forward copy of ai's `ai_video_usage` as ai migration 7 made it (same columns, same checks,
-- same ids), renamed `video_usage` here, plus what the ledger needs now that it lives on its own:
--   video_usage          one row per video job (`ref_id`, the video service's job id): reserved
--                        when the job is accepted, settled when it finishes, released (no longer
--                        counted) when it fails, is cancelled or was not paid. Counts and ids only:
--                        no footage, no file name, no athlete and no result.
--   video_usage_alerts   the 80% / 100% alerts already sent, once per (academy, month, threshold)
--                        (ai keeps these as `ai_credit_alerts` rows with pool = 'video')
--   video_usage_copies   one row per academy once its rows were copied from ai (the copy runs on
--                        the academy's first call with `carve.ai_video_usage.enabled` on)
--   video_usage_tenants  global by design (ids only): which academies the hourly expiry, the
--                        retention job, the operator's footage view and a member's erasure visit
--
-- The data itself moves at run time, not here: each service has its own database, so this file
-- can't read ai's. The copy is per academy, under an advisory lock, ids kept, ON CONFLICT DO
-- NOTHING (usage-copy.function.ts). Tenant-owned tables: RLS ENABLE + FORCE.

CREATE TABLE video_usage (
  id             uuid PRIMARY KEY,
  tenant_id      uuid NOT NULL,
  user_id        uuid NOT NULL,                      -- who started the job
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
  CONSTRAINT video_usage_ref_chk CHECK (length(ref_id) BETWEEN 1 AND 64),
  CONSTRAINT video_usage_minutes_chk CHECK (minutes BETWEEN 1 AND 1440),
  CONSTRAINT video_usage_videos_chk CHECK (
    videos >= 1 AND plan_videos >= 0 AND top_up_videos >= 0 AND plan_videos + top_up_videos = videos
  ),
  CONSTRAINT video_usage_status_chk CHECK (status IN ('reserved', 'settled', 'released')),
  CONSTRAINT video_usage_reason_chk CHECK (
    (status = 'released') = (release_reason IS NOT NULL)
    AND (release_reason IS NULL OR release_reason IN ('failed', 'cancelled', 'unpaid'))
  )
);
CREATE UNIQUE INDEX video_usage_tenant_ref_uidx ON video_usage (tenant_id, ref_id);
CREATE INDEX video_usage_tenant_created_idx ON video_usage (tenant_id, created_at DESC);

CREATE TABLE video_usage_alerts (
  id         uuid PRIMARY KEY,
  tenant_id  uuid NOT NULL,
  month      text NOT NULL,                          -- YYYY-MM (UTC)
  threshold  integer NOT NULL CHECK (threshold IN (80, 100)),
  sent_at    timestamptz NOT NULL
);
CREATE UNIQUE INDEX video_usage_alerts_key_uidx ON video_usage_alerts (tenant_id, month, threshold);

CREATE TABLE video_usage_copies (
  tenant_id  uuid PRIMARY KEY,
  copied_at  timestamptz NOT NULL DEFAULT now(),
  usage_rows integer NOT NULL DEFAULT 0 CHECK (usage_rows >= 0),
  alerts     integer NOT NULL DEFAULT 0 CHECK (alerts >= 0)
);

ALTER TABLE video_usage ENABLE ROW LEVEL SECURITY;
ALTER TABLE video_usage FORCE ROW LEVEL SECURITY;
CREATE POLICY video_usage_tenant_isolation ON video_usage
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY video_usage_migration_bypass ON video_usage
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

ALTER TABLE video_usage_alerts ENABLE ROW LEVEL SECURITY;
ALTER TABLE video_usage_alerts FORCE ROW LEVEL SECURITY;
CREATE POLICY video_usage_alerts_tenant_isolation ON video_usage_alerts
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY video_usage_alerts_migration_bypass ON video_usage_alerts
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

ALTER TABLE video_usage_copies ENABLE ROW LEVEL SECURITY;
ALTER TABLE video_usage_copies FORCE ROW LEVEL SECURITY;
CREATE POLICY video_usage_copies_tenant_isolation ON video_usage_copies
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY video_usage_copies_migration_bypass ON video_usage_copies
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- ─── global by design (ids only) ────────────────────────────────────────────────────────────
-- video_usage_tenants: which academies hold usage rows here (written with each copy and each
-- reservation), as ai's `known_tenants` is for ai. Erased with the academy (globalTables).
CREATE TABLE video_usage_tenants (
  tenant_id     uuid PRIMARY KEY,
  first_seen_at timestamptz NOT NULL
);
