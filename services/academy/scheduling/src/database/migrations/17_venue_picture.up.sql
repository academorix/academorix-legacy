-- ACA-706 (FA-12e): a venue's picture (the photo of the ground the family app shows on a session
-- held there). The file id of a manager's own `venue_picture` image upload in platform/files
-- (private bucket, scanned, owner = the venue resource); never bytes, a URL or a file name. Signed
-- per read, derived copy only. Places only: never a person.
ALTER TABLE resources ADD COLUMN picture_file_id text NULL;
