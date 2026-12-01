-- files: staff photo notice holds (ACA-683 promotion #8c: ACA-2964, ACA-2965), behind the platform
-- flag `staffPhoto.hideUnacknowledgedPublished` (off everywhere until the adversarial verify).
--
-- `notice_held_at`: set while a family-visible copy carries a staff photo whose staff member has
-- not acknowledged the photo notice line (a media library copy into a community post, or the
-- community copy of a published Showcase output). A held file is signed for nobody on every route,
-- like a take-down, but it is NOT a take-down: nothing is deleted, no cleanup is recorded, and the
-- sweep clears it by itself once the acknowledgement lands (or the flag is off). Same tenant only
-- (RLS unchanged). A take-down (`hidden_at`) stays final and is never cleared here.

ALTER TABLE files ADD COLUMN notice_held_at timestamptz NULL;

CREATE INDEX IF NOT EXISTS files_notice_held_idx ON files (tenant_id)
  WHERE notice_held_at IS NOT NULL;
