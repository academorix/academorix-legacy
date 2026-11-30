-- video-analysis, ACA-1430 (flag video.matchNote, off everywhere): the coach's spoken note on a match.
-- Numbered 17 (re-cut onto 22d, ideas-recut i7; written as 15): this base holds 1-12 and 16, branches in
-- flight claim 13 (match data, season reels, clip notes), 14 (data platform, clip note review), 15
-- (session video) and 16 (season reels); staging has applied 12 and production's deployed tree stops at
-- 10, so 17 is the next free number above every one of them (ACA-2851 migration-order rule).
--
-- One row per match: a short voice recording kept with the match. The recording itself is a private
-- `match_note` file slot in platform/files (scanned, never signed by the generic download, never a URL
-- here); this row names the file and says who recorded it and when. NO audio, transcript or text.
-- Staff only: the team's coaches and the staff who may open the match (the service decides; families
-- never read it). A coach may say a child's name in it, so it is never sent to a model or a notice.
-- Re-recording replaces the row's file (the old file is removed by the service). Deleted with its
-- match (cascade) and with the academy (tenant erasure).
-- Tenant isolation: tenant-owned (RLS ENABLE + FORCE; template tenantTableSql).

CREATE TABLE video_match_notes (
  id           uuid PRIMARY KEY,                       -- vmn_…
  tenant_id    uuid NOT NULL,
  match_id     uuid NOT NULL REFERENCES video_matches (id) ON DELETE CASCADE,
  file_id      uuid NOT NULL,                          -- file_… (platform/files, purpose match_note)
  duration_s   integer NOT NULL,                       -- whole seconds, as the recorder measured them
  recorded_by  uuid NOT NULL,                          -- usr_… the coach who recorded it
  recorded_at  timestamptz NOT NULL,
  CONSTRAINT video_match_notes_duration_chk CHECK (duration_s BETWEEN 1 AND 300)
);
CREATE UNIQUE INDEX video_match_notes_match_uidx ON video_match_notes (match_id);

-- video_match_notes: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS video_match_notes_tenant_idx ON video_match_notes (tenant_id);
ALTER TABLE video_match_notes ENABLE ROW LEVEL SECURITY;
ALTER TABLE video_match_notes FORCE ROW LEVEL SECURITY;
CREATE POLICY video_match_notes_tenant_isolation ON video_match_notes
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY video_match_notes_migration_bypass ON video_match_notes
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
