-- Down of 16_ai_video_usage_carve (ACA-2797): remove the carve markers. No data is changed.
COMMENT ON TABLE ai_video_usage IS NULL;
-- migration-safety: allow down of the carve's own nullable marker column (ACA-2797), no data in it but a copy time
ALTER TABLE ai_video_usage DROP COLUMN IF EXISTS carved_at;
