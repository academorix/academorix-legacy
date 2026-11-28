-- ACA-1142 (SP-3, staff official photos; tenancy/staff-photos.ts), two of the review's low notes.
--
-- purge_lease: set by the purge (`finish`) in one short transaction before it asks the files
-- service to delete every file the staff record owns, and cleared (or the row deleted) in a second
-- short one. No connection or row lock is held across that call any more. While the lease stands
-- (15 minutes at most), a write that attached a file meanwhile is refused, a return does not clear
-- `left_at` and no other purge starts on the row. No personal data: a timestamp.
ALTER TABLE staff_official_photos ADD COLUMN purge_lease timestamptz;

-- Global by design (like staff_photo_purge_schedule): the accounts identity erased
-- (`account-erased`), recorded before their photos are deleted, so no reviewer can add an
-- official photo for an erased account afterwards, inside the erasure window or later (iam may
-- still list their roles). Opaque user ids only: no name, staff id, file id or tenant id.
CREATE TABLE staff_photo_erased_users (
  user_id    uuid PRIMARY KEY,
  erased_at  timestamptz NOT NULL DEFAULT now()
);
