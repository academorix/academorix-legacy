-- files: the staff photo a copy carries (ACA-683 promotion #8d, d2), behind the platform flag
-- `staffPhoto.hideUnacknowledgedPublished` (off everywhere until the adversarial verify).
--
-- `staff_photo_source_id`: the staff official photo (`staff_official_photo` file id) a media
-- library copy carries: the original its copy chain (`media_source_id`) starts at. Recorded per
-- SOURCE PHOTO, not per staff member, when the copy is made (`copyLibraryMedia`) and by the
-- 5-minute notice sweep (`files-notice-hold-sweep`) for copies made before this column, so it
-- outlives the chain: a withdrawn, removed or replaced photo's file row is deleted, and its copies
-- must still be held. No foreign key on purpose (the source row goes; the id must stay).
--
-- The sweep holds a family-visible copy (`notice_held_at`) while its source photo is not cleared
-- for families (notice pending, no longer the current approved photo, its staff member left, or
-- its file gone) and restores it only when that reason clears. Same tenant only (RLS unchanged);
-- an id only, no name.
--
-- No backfill here: a migration has no RLS tenant context to walk chains under, and the sweep
-- records the source for every existing copy on its first run (per academy, under its RLS
-- context); a copy whose chain already broke is matched by its bytes in `staff_photo_hashes`.

ALTER TABLE files ADD COLUMN staff_photo_source_id uuid NULL;

CREATE INDEX IF NOT EXISTS files_staff_photo_source_idx ON files (tenant_id, staff_photo_source_id)
  WHERE staff_photo_source_id IS NOT NULL;
