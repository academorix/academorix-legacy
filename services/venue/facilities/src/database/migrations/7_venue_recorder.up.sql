-- facilities: the venue recorder (ACA-2832, Cameras 3; DPIA addendum apps/academorix/docs/src/internal/policies/dpia-venue-recorder-addendum-2026-11-29.md),
-- behind venue.cameras.available (platform) + venue.cameras (the academy's Ops switch), both off everywhere.
--
-- A recorder is a box at one venue that records the venue's RTSP cameras. It pairs with a one-time code (10 minutes,
-- once, one venue), records only booked sessions with recording switched on while it holds an arm lease (the consent
-- gate armed on the server), and uploads each file itself over outbound HTTPS. No row holds a person's name, a
-- check-in or a consent answer: ids, times, counts and the academy's own words for cameras and recorders.
--
-- recorder_keys is global by design (looked up before the academy is known: a pairing code typed on the box, the
-- box's credential on every request): a SHA-256 of the secret, its kind, the academy and the row it opens. No secret
-- and no personal data; code-enforced (a lookup answers one row by its hash). One `academy` row per academy that ever
-- paired a recorder (its hash is of the academy id, not a secret) lets the daily retention find every academy with
-- recordings to purge, even after its recorders were unpaired; tenant erasure deletes it with the rest.

CREATE TABLE recorder_keys (
  key_hash    text PRIMARY KEY,                      -- hex SHA-256 of the normalised code or of the credential
  kind        text NOT NULL,                         -- pair_code | credential | academy
  tenant_id   uuid NOT NULL,
  ref_id      uuid NOT NULL,                         -- the code row (vrp_), the recorder (rcb_) or the academy itself
  expires_at  timestamptz,                           -- a code's end; null for a credential
  created_at  timestamptz NOT NULL,
  CONSTRAINT recorder_keys_kind_check CHECK (kind IN ('pair_code', 'credential', 'academy')),
  CONSTRAINT recorder_keys_hash_check CHECK (key_hash ~ '^[0-9a-f]{64}$'),
  CONSTRAINT recorder_keys_expiry_check CHECK ((kind = 'pair_code') = (expires_at IS NOT NULL))
);
CREATE INDEX recorder_keys_ref_idx ON recorder_keys (ref_id);
CREATE INDEX recorder_keys_tenant_idx ON recorder_keys (tenant_id);

CREATE TABLE venue_recorder_codes (
  id           uuid PRIMARY KEY,                     -- vrp_…
  tenant_id    uuid NOT NULL,
  scope_id     uuid NOT NULL,                        -- the venue's branch node
  scope_path   ltree NOT NULL,
  venue_id     uuid NOT NULL,                        -- the venue (res_…) the code pairs a recorder with, and only it
  expires_at   timestamptz NOT NULL,
  used_at      timestamptz,
  recorder_id  uuid,                                 -- the recorder it paired
  revoked_at   timestamptz,                          -- cancelled, or replaced by a newer code for the venue
  created_by   uuid NOT NULL,
  created_at   timestamptz NOT NULL,
  CONSTRAINT venue_recorder_codes_window_check CHECK (expires_at > created_at),
  CONSTRAINT venue_recorder_codes_used_check CHECK ((used_at IS NULL) = (recorder_id IS NULL))
);

CREATE TABLE venue_recorders (
  id                uuid PRIMARY KEY,                -- rcb_…
  tenant_id         uuid NOT NULL,
  scope_id          uuid NOT NULL,
  scope_path        ltree NOT NULL,
  venue_id          uuid NOT NULL,
  name              text NOT NULL,                   -- the academy's words ("Equipment room recorder")
  paired_at         timestamptz NOT NULL,
  paired_by         uuid NOT NULL,                   -- who made the code
  code_id           uuid NOT NULL,
  software_version  text,
  last_seen_at      timestamptz,
  buffer_used_bytes bigint NOT NULL,
  buffer_cap_bytes  bigint NOT NULL,
  pending_uploads   int NOT NULL,
  lost_files        int NOT NULL,                    -- files the box's ring buffer had to drop before upload
  revoked_at        timestamptz,                     -- unpaired: its credential is gone
  revoked_by        uuid,
  version           int NOT NULL,
  created_at        timestamptz NOT NULL,
  updated_at        timestamptz NOT NULL,
  CONSTRAINT venue_recorders_name_check CHECK (char_length(name) BETWEEN 1 AND 60),
  CONSTRAINT venue_recorders_numbers_check CHECK (
    buffer_used_bytes >= 0 AND buffer_cap_bytes >= 0 AND pending_uploads >= 0 AND lost_files >= 0
  ),
  CONSTRAINT venue_recorders_version_check CHECK (char_length(coalesce(software_version, '')) <= 40 AND version >= 1)
);

CREATE TABLE recorder_found_cameras (
  id            uuid PRIMARY KEY,                    -- vrf_…
  tenant_id     uuid NOT NULL,
  recorder_id   uuid NOT NULL,
  device_key    text NOT NULL,                       -- hex SHA-256 of the camera's ONVIF endpoint address, from the box
  manufacturer  text,
  model         text,
  first_seen_at timestamptz NOT NULL,
  last_seen_at  timestamptz NOT NULL,
  CONSTRAINT recorder_found_cameras_device_unique UNIQUE (recorder_id, device_key),
  CONSTRAINT recorder_found_cameras_key_check CHECK (device_key ~ '^[0-9a-f]{64}$'),
  CONSTRAINT recorder_found_cameras_words_check CHECK (
    char_length(coalesce(manufacturer, '')) <= 60 AND char_length(coalesce(model, '')) <= 60
  )
);

CREATE TABLE venue_cameras (
  id               uuid PRIMARY KEY,                 -- vcm_…
  tenant_id        uuid NOT NULL,
  scope_id         uuid NOT NULL,
  scope_path       ltree NOT NULL,
  venue_id         uuid NOT NULL,
  space_id         uuid NOT NULL,                    -- the space it watches (res_…), under venue_id
  name             text NOT NULL,
  connection       text NOT NULL,                    -- recorder (Cameras 3); own_stream and phone are Cameras 1's
  recorder_id      uuid,
  device_key       text,
  picture          boolean,                          -- the camera gave a picture at the recorder's last report
  last_picture_at  timestamptz,
  offline_since    timestamptz,
  removed_at       timestamptz,
  removed_by       uuid,
  version          int NOT NULL,
  created_by       uuid NOT NULL,
  created_at       timestamptz NOT NULL,
  updated_at       timestamptz NOT NULL,
  CONSTRAINT venue_cameras_name_check CHECK (char_length(name) BETWEEN 1 AND 60),
  CONSTRAINT venue_cameras_connection_check CHECK (connection IN ('own_stream', 'recorder', 'phone')),
  CONSTRAINT venue_cameras_recorder_check CHECK (
    connection <> 'recorder' OR (recorder_id IS NOT NULL AND device_key ~ '^[0-9a-f]{64}$')
  ),
  CONSTRAINT venue_cameras_version_check CHECK (version >= 1)
);
CREATE UNIQUE INDEX venue_cameras_device_live_unique ON venue_cameras (recorder_id, device_key)
  WHERE removed_at IS NULL AND recorder_id IS NOT NULL;

CREATE TABLE camera_session_recording (
  event_id      uuid PRIMARY KEY,                    -- the session (evt_…)
  tenant_id     uuid NOT NULL,
  scope_id      uuid NOT NULL,
  scope_path    ltree NOT NULL,
  recording_on  boolean NOT NULL,
  set_by        uuid NOT NULL,
  set_at        timestamptz NOT NULL
);

CREATE TABLE camera_arm_leases (
  id           uuid PRIMARY KEY,                     -- rcl_…
  tenant_id    uuid NOT NULL,
  camera_id    uuid NOT NULL,
  recorder_id  uuid NOT NULL,
  event_id     uuid NOT NULL,
  issued_at    timestamptz NOT NULL,
  valid_until  timestamptz NOT NULL,
  checked_in   int NOT NULL,                         -- how many were checked in when the gate armed (a count only)
  CONSTRAINT camera_arm_leases_window_check CHECK (valid_until > issued_at AND checked_in >= 1)
);
CREATE INDEX camera_arm_leases_lookup_idx ON camera_arm_leases (tenant_id, camera_id, event_id, issued_at);

CREATE TABLE camera_recordings (
  id              uuid PRIMARY KEY,                  -- vcr_…
  tenant_id       uuid NOT NULL,
  scope_id        uuid NOT NULL,
  scope_path      ltree NOT NULL,
  camera_id       uuid NOT NULL,
  recorder_id     uuid NOT NULL,
  event_id        uuid NOT NULL,
  started_at      timestamptz NOT NULL,
  ended_at        timestamptz NOT NULL,
  size_bytes      bigint NOT NULL,
  sha256          text NOT NULL,
  status          text NOT NULL,                     -- uploading | stored | discarded | purged
  discard_reason  text,
  file_id         uuid,                              -- the venue_recording file slot (files service)
  decided_at      timestamptz NOT NULL,
  stored_at       timestamptz,
  purged_at       timestamptz,
  created_at      timestamptz NOT NULL,
  updated_at      timestamptz NOT NULL,
  CONSTRAINT camera_recordings_file_unique UNIQUE (camera_id, event_id, started_at),
  CONSTRAINT camera_recordings_status_check CHECK (status IN ('uploading', 'stored', 'discarded', 'purged')),
  CONSTRAINT camera_recordings_sha_check CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  CONSTRAINT camera_recordings_window_check CHECK (ended_at > started_at AND size_bytes > 0),
  CONSTRAINT camera_recordings_discard_check CHECK ((status = 'discarded') = (discard_reason IS NOT NULL))
);
CREATE INDEX camera_recordings_retention_idx ON camera_recordings (tenant_id, status, started_at);
CREATE INDEX camera_recordings_camera_idx ON camera_recordings (tenant_id, camera_id, started_at DESC);

-- venue_recorder_codes: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS venue_recorder_codes_tenant_idx ON venue_recorder_codes (tenant_id);
CREATE INDEX IF NOT EXISTS venue_recorder_codes_scope_path_gist ON venue_recorder_codes USING GIST (scope_path);
ALTER TABLE venue_recorder_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE venue_recorder_codes FORCE ROW LEVEL SECURITY;
CREATE POLICY venue_recorder_codes_tenant_isolation ON venue_recorder_codes
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY venue_recorder_codes_migration_bypass ON venue_recorder_codes
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- venue_recorders: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS venue_recorders_tenant_idx ON venue_recorders (tenant_id);
CREATE INDEX IF NOT EXISTS venue_recorders_scope_path_gist ON venue_recorders USING GIST (scope_path);
ALTER TABLE venue_recorders ENABLE ROW LEVEL SECURITY;
ALTER TABLE venue_recorders FORCE ROW LEVEL SECURITY;
CREATE POLICY venue_recorders_tenant_isolation ON venue_recorders
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY venue_recorders_migration_bypass ON venue_recorders
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- recorder_found_cameras: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS recorder_found_cameras_tenant_idx ON recorder_found_cameras (tenant_id);
ALTER TABLE recorder_found_cameras ENABLE ROW LEVEL SECURITY;
ALTER TABLE recorder_found_cameras FORCE ROW LEVEL SECURITY;
CREATE POLICY recorder_found_cameras_tenant_isolation ON recorder_found_cameras
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY recorder_found_cameras_migration_bypass ON recorder_found_cameras
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- venue_cameras: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS venue_cameras_tenant_idx ON venue_cameras (tenant_id);
CREATE INDEX IF NOT EXISTS venue_cameras_scope_path_gist ON venue_cameras USING GIST (scope_path);
ALTER TABLE venue_cameras ENABLE ROW LEVEL SECURITY;
ALTER TABLE venue_cameras FORCE ROW LEVEL SECURITY;
CREATE POLICY venue_cameras_tenant_isolation ON venue_cameras
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY venue_cameras_migration_bypass ON venue_cameras
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- camera_session_recording: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS camera_session_recording_tenant_idx ON camera_session_recording (tenant_id);
CREATE INDEX IF NOT EXISTS camera_session_recording_scope_path_gist ON camera_session_recording USING GIST (scope_path);
ALTER TABLE camera_session_recording ENABLE ROW LEVEL SECURITY;
ALTER TABLE camera_session_recording FORCE ROW LEVEL SECURITY;
CREATE POLICY camera_session_recording_tenant_isolation ON camera_session_recording
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY camera_session_recording_migration_bypass ON camera_session_recording
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- camera_arm_leases: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS camera_arm_leases_tenant_idx ON camera_arm_leases (tenant_id);
ALTER TABLE camera_arm_leases ENABLE ROW LEVEL SECURITY;
ALTER TABLE camera_arm_leases FORCE ROW LEVEL SECURITY;
CREATE POLICY camera_arm_leases_tenant_isolation ON camera_arm_leases
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY camera_arm_leases_migration_bypass ON camera_arm_leases
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- camera_recordings: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS camera_recordings_tenant_idx ON camera_recordings (tenant_id);
CREATE INDEX IF NOT EXISTS camera_recordings_scope_path_gist ON camera_recordings USING GIST (scope_path);
ALTER TABLE camera_recordings ENABLE ROW LEVEL SECURITY;
ALTER TABLE camera_recordings FORCE ROW LEVEL SECURITY;
CREATE POLICY camera_recordings_tenant_isolation ON camera_recordings
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY camera_recordings_migration_bypass ON camera_recordings
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
