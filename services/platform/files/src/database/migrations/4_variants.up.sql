-- files: image derivatives (row 2.64, §10.10). After a `clean` verdict the `files-derive`
-- subscription writes bounded WebP variants (EXIF / GPS stripped) of a profile photo, academy logo
-- or activity attachment beside the original, under `<object_key>/v/<size>`, and records the sizes
-- written here. Empty until derived (or for a file that can't be decoded); `downloadUrl?variant=`
-- then falls back to the original. RLS on `files` is unchanged.
ALTER TABLE files ADD COLUMN variants text[] NOT NULL DEFAULT '{}';
