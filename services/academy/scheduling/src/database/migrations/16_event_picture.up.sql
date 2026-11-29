-- ACA-706 (FA-12e): a session's picture (the poster the family app shows on an event). The file id
-- of a staff member's own `event_picture` image upload in platform/files (private bucket, scanned,
-- owner = the session); never bytes, a URL or a file name. Signed per read, derived copy only.
ALTER TABLE events ADD COLUMN picture_file_id text NULL;
