-- Down of 1_video_allowance (ACA-2796). Safe only while `carve.video_allowance.enabled` is off
-- everywhere: then tenancy still owns every pack and these tables hold copies at most (the copy
-- never deletes tenancy's rows). With the carve on, copy back first (the follow-up named in the
-- ACA-2796 report), or packs bought after the switch are lost.
-- migration-safety: allow down of the carve's own new tables (ACA-2796), copies only while the flag is off
DROP TABLE IF EXISTS video_allowance_copies;
-- migration-safety: allow down of the carve's own new tables (ACA-2796), copies only while the flag is off
DROP TABLE IF EXISTS video_top_up_spends;
-- migration-safety: allow down of the carve's own new tables (ACA-2796), copies only while the flag is off
DROP TABLE IF EXISTS video_top_ups;
