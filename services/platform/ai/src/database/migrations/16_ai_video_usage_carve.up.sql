-- ACA-2797: the Video Analytics usage ledger (`ai_video_usage`) carved into
-- services/vision/video-allowance (its `video_usage`), behind `carve.ai_video_usage.enabled`
-- (global, off everywhere).
--
-- Additive only. With the flag off ai still reserves, settles and releases here exactly as before,
-- so nothing is dropped or renamed in this release. With it on, each academy's rows are copied to
-- video-allowance on its first call there (ids kept); `ai.exportVideoUsage` stamps `carved_at` on
-- what it handed over, so ai's hourly expiry leaves those rows to video-allowance and the
-- operator's footage view counts them once. The table is dropped in the release after the flag is
-- on in production (the follow-up named in the ACA-2797 report).

ALTER TABLE ai_video_usage ADD COLUMN carved_at timestamptz NULL;

COMMENT ON TABLE ai_video_usage IS
  'Carved to video-allowance.video_usage (ACA-2797); rows with carved_at were copied there. Dropped once carve.ai_video_usage.enabled is on in production.';
