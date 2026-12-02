-- Down of 2_video_usage (ACA-2797). Safe only while `carve.ai_video_usage.enabled` is off
-- everywhere: then ai still owns every video job's row and these tables hold copies at most (the
-- copy never deletes ai's rows). With the carve on, copy back first (the follow-up named in the
-- ACA-2797 report), or reservations made after the switch are lost.
-- migration-safety: allow down of the carve's own new tables (ACA-2797), copies only while the flag is off
DROP TABLE IF EXISTS video_usage_tenants;
-- migration-safety: allow down of the carve's own new tables (ACA-2797), copies only while the flag is off
DROP TABLE IF EXISTS video_usage_copies;
-- migration-safety: allow down of the carve's own new tables (ACA-2797), copies only while the flag is off
DROP TABLE IF EXISTS video_usage_alerts;
-- migration-safety: allow down of the carve's own new tables (ACA-2797), copies only while the flag is off
DROP TABLE IF EXISTS video_usage;
