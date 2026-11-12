-- Review 2026-11-12, M4: photo or video consent withdrawn for a child of a live session's
-- audience. The session never offers a replay again, whatever state it was in when the consent
-- went (still live, or ended with the provider's delete failing), and the hourly purge deletes
-- its recording at the provider until that succeeds.
ALTER TABLE live_sessions ADD COLUMN no_replay boolean NOT NULL DEFAULT false;
