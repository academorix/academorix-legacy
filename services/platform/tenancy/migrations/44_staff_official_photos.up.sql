-- Staff official photos (owner decision 2026-11-14; tenancy/staff-photos.ts). One row per staff
-- record that ever had a photo in this academy: the approved photo (shown academy-wide where the
-- person appears in a staff role), at most one waiting photo (seen only by its owner and the
-- reviewers), the last rejection, and when the person stopped holding a staff role here. The
-- images are `staff_official_photo` file slots in platform/files (owner = the staff record);
-- this table holds ids, times and the rejection reason only. No face data of any kind.

CREATE TABLE staff_official_photos (
  tenant_id        uuid NOT NULL,
  staff_id         uuid NOT NULL,          -- stf_… (structure_staff)
  user_id          uuid NOT NULL,          -- usr_… the staff member's login (self check, erasure)
  approved_file_id uuid,                   -- fil_… shown everywhere; null = none approved
  approved_at      timestamptz,
  approved_by      uuid,
  pending_file_id  uuid,                   -- fil_… waiting; only its owner and reviewers see it
  submitted_at     timestamptz,
  rejected_reason  text,                   -- last rejection (≤ 200 chars), cleared on next submit
  rejected_at      timestamptz,
  rejected_by      uuid,
  left_at          timestamptz,            -- holds no staff role here any more; purged 30 days later
  -- fil_… the row let go of (replaced, rejected, withdrawn, removed, purged, erased) and not yet
  -- confirmed deleted by platform/files; retried by the purge sweep until they are really gone.
  doomed_file_ids  uuid[] NOT NULL DEFAULT '{}',
  version          integer NOT NULL DEFAULT 1,
  updated_at       timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, staff_id)
);
CREATE INDEX staff_official_photos_user_idx ON staff_official_photos (tenant_id, user_id);

ALTER TABLE staff_official_photos ENABLE ROW LEVEL SECURITY;
ALTER TABLE staff_official_photos FORCE ROW LEVEL SECURITY;
CREATE POLICY staff_official_photos_tenant_isolation ON staff_official_photos
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY staff_official_photos_migration_bypass ON staff_official_photos
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- Global by design (like staff_transfer_schedule): tenant ids and the day the purge sweep
-- (`tenancy-staff-photo-purge`) is next due for them. No staff, user or file id.
CREATE TABLE staff_photo_purge_schedule (
  tenant_id uuid PRIMARY KEY,
  due_on    date NOT NULL
);
