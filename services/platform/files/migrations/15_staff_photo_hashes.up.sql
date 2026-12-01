-- files: staff photo content hashes (ACA-683 promotion #8d, d1), behind the platform flag
-- `staffPhoto.hideUnacknowledgedPublished` (off everywhere until the adversarial verify).
--
-- One row per staff official photo image: its original (`variant` = '') and each derived width
-- ('256', '1024': the only copies anyone is ever handed). `pixel_sha256` is the exact hash of the
-- DECODED pixels (`px1:<hex>`, staff-photo-hash.ts; null when no decoder reads the image),
-- `byte_sha256` the hash of the stored bytes ('' for an object that was already gone: nothing to
-- compare). An upload into a slot families or the public see is refused when it matches a staff
-- photo that is not, right now, shown and acknowledged (pending, waiting for the notice,
-- withdrawn, replaced, rejected, purged).
--
-- The row outlives the FILE on purpose (no foreign key, no cascade): a withdrawn photo must keep
-- matching after its file is deleted, while the person is staff or inside the 30-day leaver
-- window. It does not outlive the PERSON: migration 17 (#8d d5) links it to the staff record and
-- the leaver purge, a late return and the account erasure delete it. It holds a file id, a width
-- word and two hashes (personal data: derived from one person's photo), never a name or the
-- image. Tenant-owned (RLS ENABLE + FORCE); tenant erasure deletes it with the academy's other
-- rows. Filled when a staff photo is uploaded and
-- derived, and backfilled for existing photos by the `files-staff-photo-hash-backfill` cron
-- (per academy, under its RLS context), since a migration cannot decode an image.

CREATE TABLE staff_photo_hashes (
  tenant_id    uuid NOT NULL,
  file_id      uuid NOT NULL,                 -- fil_… the staff official photo (may be gone)
  variant      text NOT NULL DEFAULT '',      -- '' = the original; else the derived width
  pixel_sha256 text NULL,                     -- px1:<hex> of the decoded RGBA pixels
  byte_sha256  text NOT NULL,                 -- hex of the stored bytes
  recorded_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, file_id, variant)
);
CREATE INDEX staff_photo_hashes_pixel_idx ON staff_photo_hashes (tenant_id, pixel_sha256)
  WHERE pixel_sha256 IS NOT NULL;
CREATE INDEX staff_photo_hashes_byte_idx ON staff_photo_hashes (tenant_id, byte_sha256);

ALTER TABLE staff_photo_hashes ENABLE ROW LEVEL SECURITY;
ALTER TABLE staff_photo_hashes FORCE ROW LEVEL SECURITY;
CREATE POLICY staff_photo_hashes_tenant_isolation ON staff_photo_hashes
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY staff_photo_hashes_migration_bypass ON staff_photo_hashes
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- The staff photo files the backfill looks for (purpose + status), cheap when nothing is missing.
CREATE INDEX IF NOT EXISTS files_staff_photo_idx ON files (tenant_id, created_at)
  WHERE purpose = 'staff_official_photo';
