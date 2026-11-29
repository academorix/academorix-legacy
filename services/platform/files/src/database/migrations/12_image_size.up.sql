-- files: the pixel size of a derived picture (sites revamp, content contract §2). Set by the
-- derive step for an academy website picture (`purpose = 'site_image'`): the size of its largest
-- derived width, so the public page reserves the space before the picture loads. Null for every
-- other file and until the variants exist. RLS on `files` is unchanged.
ALTER TABLE files ADD COLUMN width integer NULL CHECK (width IS NULL OR width BETWEEN 1 AND 20000);
ALTER TABLE files ADD COLUMN height integer NULL CHECK (height IS NULL OR height BETWEEN 1 AND 20000);
