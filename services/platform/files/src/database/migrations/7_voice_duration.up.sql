-- files: a voice note's length (2.70, spec 054 OD-3). Set only for an audio message
-- attachment (`purpose = 'message'`), declared at requestUpload and bounded to five minutes;
-- null for every other file. RLS on `files` is unchanged.
ALTER TABLE files ADD COLUMN duration_seconds integer NULL
  CHECK (duration_seconds IS NULL OR duration_seconds BETWEEN 1 AND 300);
