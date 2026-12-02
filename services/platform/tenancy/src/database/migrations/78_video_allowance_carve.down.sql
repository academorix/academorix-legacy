-- Down of 78_video_allowance_carve (ACA-2796): the carve markers only; no pack or spend changes.
COMMENT ON TABLE video_top_ups IS NULL;
COMMENT ON TABLE video_top_up_spends IS NULL;
-- migration-safety: allow down of 78's own marker column (ACA-2796); no pack data in it
ALTER TABLE video_top_up_spends DROP COLUMN IF EXISTS carved_at;
-- migration-safety: allow down of 78's own marker column (ACA-2796); no pack data in it
ALTER TABLE video_top_ups DROP COLUMN IF EXISTS carved_at;
