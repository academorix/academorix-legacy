-- video-analysis: a session's recording filed as its match video (ACA-2831, Cameras 2; DPIA venue recorder addendum
-- section 9). Numbered above r3's 13 and r4's 14 (the data platform) and every applied version (ACA-2851).
--
-- A match's video is a coach's upload or, now, a recorded session's recording that facilities hands over and files
-- copies server side. The match keeps where it came from: the camera and the session (ids only), and while a copy is
-- under way, since when (a coach's upload waits for it; a claim older than an hour is over). No name, no picture.

ALTER TABLE video_matches
  ADD COLUMN source text NOT NULL DEFAULT 'upload',
  ADD COLUMN source_camera_id uuid,
  ADD COLUMN source_event_id uuid,
  ADD COLUMN copy_started_at timestamptz,
  ADD CONSTRAINT video_matches_source_chk CHECK (source IN ('upload', 'session_recording')),
  ADD CONSTRAINT video_matches_source_ids_chk CHECK (
    source <> 'session_recording' OR (source_camera_id IS NOT NULL AND source_event_id IS NOT NULL)
  ),
  ADD CONSTRAINT video_matches_copy_claim_chk CHECK (
    copy_started_at IS NULL OR (source_camera_id IS NOT NULL AND source_event_id IS NOT NULL)
  );
