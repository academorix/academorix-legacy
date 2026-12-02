-- marketing: site_images.key and site_downloads.key have the key shape (ACA-3001, CTO 1 Dec).
--
-- One server writer sets each key (newKey(): `img_` / `dl_` + 16 base64url characters), and the
-- readers check the shape with SITE_IMAGE_KEY / SITE_DOWNLOAD_KEY (@academorix/domain) before any
-- query. These CHECKs let the database hold the same shape, matching those validators: `img_` (or
-- `dl_`) + 8 to 40 base64url characters.
--
-- NOT VALID: new and updated rows are checked from now on; existing rows are not re-read during the
-- deploy (every stored key came from newKey()). VALIDATE CONSTRAINT can follow once a read-only count
-- on each environment is zero.
--
-- RLS: both tables keep ENABLE + FORCE and their tenant policies; two checks, no data change.
ALTER TABLE site_images
  ADD CONSTRAINT site_images_key_shape CHECK (key ~ '^img_[A-Za-z0-9_-]{8,40}$') NOT VALID;

ALTER TABLE site_downloads
  ADD CONSTRAINT site_downloads_key_shape CHECK (key ~ '^dl_[A-Za-z0-9_-]{8,40}$') NOT VALID;
