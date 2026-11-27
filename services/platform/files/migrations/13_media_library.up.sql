-- files: the academy's media library (ACA-893, lead ruling). The library lists files the academy
-- already holds under three consented purposes (community_media, goal_photo, staff_official_photo);
-- each item is shown only while its owner service's own consent check passes (`media-library.ts`).
--
-- `hidden_at`: set at once by a take-down (staff with `media.manage`, or a family's consent
-- withdrawal through the owner service). From then on the file is signed for nobody, on every
-- surface (`downloadUrl`, `ownedFileUrl(s)`, `fileContent`, `attachFiles`), and its objects are
-- recorded in `object_cleanup` (reason `media_takedown`) to be deleted after the files retention
-- window (`files.media.takedownDays`). Never cleared: a take-down is final.
--
-- `media_source_id`: the library item a copy was made from (`useLibraryMedia`), so a take-down of
-- the source reaches every copy made from it. Same tenant only (RLS unchanged).

ALTER TABLE files ADD COLUMN hidden_at timestamptz NULL;
ALTER TABLE files ADD COLUMN media_source_id uuid NULL;

CREATE INDEX IF NOT EXISTS files_media_library_idx ON files (tenant_id, purpose, created_at DESC)
  WHERE hidden_at IS NULL AND owner_id IS NOT NULL
    AND purpose IN ('community_media', 'goal_photo', 'staff_official_photo');
CREATE INDEX IF NOT EXISTS files_media_source_idx ON files (tenant_id, media_source_id)
  WHERE media_source_id IS NOT NULL;
