-- files: staff photo hashes follow the person (ACA-683 promotion #8d, d5; DPIA draft
-- "dpia-staff-photo-hashes", section 3 items 2 to 6).
--
-- `staff_id`: the tenancy staff record (`stf_…` as a uuid) the hashed staff photo is attached to.
-- Uploads are hashed BEFORE they are attached, so it is filled when the file is attached
-- (`attachFiles`), when a width is hashed after the attach, and by the
-- `files-staff-photo-hash-backfill` cron from `files.owner_id` while the file row is there.
-- NULL for rows recorded before this column whose file was already gone, and for uploads never
-- attached to a staff record.
--
-- Why: once a withdrawn, replaced or rejected photo's file is deleted, tenancy forgets its file
-- id; this link is how the 30-day leaver purge, a late return and the account erasure find that
-- person's rows and delete them (`removeStaffPhotoHashes`, called by tenancy's purge `finish()`).
-- A row of a LIVE file is never deleted by them. Rows with no staff id whose file is gone (never
-- attached) are deleted by the backfill cron after a day. The academy's erasure still deletes
-- the whole table with its other rows.
--
-- RLS unchanged (ENABLE + FORCE, tenant isolation + the migration bypass of migration 15). No
-- foreign key (tenancy owns staff records). An id only: still no name, person or user id.

ALTER TABLE staff_photo_hashes ADD COLUMN staff_id uuid NULL;

CREATE INDEX IF NOT EXISTS staff_photo_hashes_staff_idx ON staff_photo_hashes (tenant_id, staff_id)
  WHERE staff_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS staff_photo_hashes_unlinked_idx ON staff_photo_hashes (tenant_id, recorded_at)
  WHERE staff_id IS NULL;
