-- facilities: cameras that stream themselves (ACA-2830, Cameras 1; boards VenueCameraAdd "A camera that sends its own
-- stream" and "A phone on a tripod"), behind venue.cameras.available (platform) + venue.cameras (the academy's Ops
-- switch), both off everywhere. Numbered above r6's 8 (the coach live view) and every applied version (ACA-2851).
--
-- Each own-stream or phone camera has one live input at the streaming provider (ADR 0034), fed over RTMPS or SRT. The
-- provider holds the only copy of its key: no row here holds a key, an ingest address with a key in it, a picture, a
-- name of a person, a check-in or a consent answer. Only the key's last four characters, when and by whom it was made,
-- ids, times and counts. A phone pairs with a one-time code like a recorder (its SHA-256 in recorder_keys, kinds
-- phone_code / phone_credential; the phone's credential is the only thing that opens it).

-- A new own-stream or phone camera is a draft until "Add the camera" (draft_until = when it is removed if nobody
-- finished it); a phone has no space until it is named in the console. Every earlier row is added (draft_until NULL).
ALTER TABLE venue_cameras ADD COLUMN draft_until timestamptz;
ALTER TABLE venue_cameras ALTER COLUMN space_id DROP NOT NULL;
ALTER TABLE venue_cameras ADD CONSTRAINT venue_cameras_space_check
  CHECK (space_id IS NOT NULL OR (draft_until IS NOT NULL AND connection = 'phone'));
ALTER TABLE venue_cameras ADD CONSTRAINT venue_cameras_draft_check
  CHECK (draft_until IS NULL OR connection IN ('own_stream', 'phone'));

ALTER TABLE recorder_keys DROP CONSTRAINT recorder_keys_kind_check;
ALTER TABLE recorder_keys ADD CONSTRAINT recorder_keys_kind_check
  CHECK (kind IN ('pair_code', 'credential', 'academy', 'phone_code', 'phone_credential'));
ALTER TABLE recorder_keys DROP CONSTRAINT recorder_keys_expiry_check;
ALTER TABLE recorder_keys ADD CONSTRAINT recorder_keys_expiry_check
  CHECK ((kind IN ('pair_code', 'phone_code')) = (expires_at IS NOT NULL));

CREATE TABLE camera_phone_codes (
  id           uuid PRIMARY KEY,                     -- vpc_…
  tenant_id    uuid NOT NULL,
  scope_id     uuid NOT NULL,                        -- the venue's branch node
  scope_path   ltree NOT NULL,
  venue_id     uuid NOT NULL,                        -- the venue (res_…) the code pairs a phone with, and only it
  expires_at   timestamptz NOT NULL,
  used_at      timestamptz,
  camera_id    uuid,                                 -- the phone camera it made
  revoked_at   timestamptz,                          -- cancelled, or replaced by a newer code for the venue
  created_by   uuid NOT NULL,
  created_at   timestamptz NOT NULL,
  CONSTRAINT camera_phone_codes_window_check CHECK (expires_at > created_at),
  CONSTRAINT camera_phone_codes_used_check CHECK ((used_at IS NULL) = (camera_id IS NULL))
);

CREATE TABLE camera_stream_inputs (
  id                uuid PRIMARY KEY,                -- vsi_…
  tenant_id         uuid NOT NULL,
  camera_id         uuid NOT NULL,                   -- the camera (vcm_…): one input per camera
  provider          text NOT NULL,                   -- the provider's key (fake under test)
  input_ref         text NOT NULL,                   -- the provider's reference for the input; never a key
  key_tail          text,                            -- the key's last four characters, once it was shown
  key_shown_at      timestamptz,                     -- when the key was last shown in full (null: never yet)
  key_shown_by      uuid,
  connected         boolean,                         -- the provider's last answer (null: it could not say)
  checked_at        timestamptz,
  first_picture_at  timestamptz,
  armed_event_id    uuid,                            -- the session it records now (recording on at the provider)
  armed_at          timestamptz,
  disabled_at       timestamptz,                     -- switched off to end a broadcast; switched on again later
  stop_owed_at      timestamptz,                     -- an arm the provider may have taken behind the rows (its answer
                                                     -- and its undo failed): the next gate step stops it first
  record_event_id   uuid,                            -- a phone: the session a coach pressed Record for
  record_at         timestamptz,
  version           int NOT NULL,
  created_at        timestamptz NOT NULL,
  updated_at        timestamptz NOT NULL,
  CONSTRAINT camera_stream_inputs_camera_unique UNIQUE (camera_id),
  CONSTRAINT camera_stream_inputs_words_check CHECK (
    char_length(provider) BETWEEN 1 AND 40 AND char_length(input_ref) BETWEEN 1 AND 200
    AND (key_tail IS NULL OR char_length(key_tail) = 4)
  ),
  CONSTRAINT camera_stream_inputs_shown_check CHECK ((key_shown_at IS NULL) = (key_shown_by IS NULL)),
  CONSTRAINT camera_stream_inputs_armed_check CHECK ((armed_event_id IS NULL) = (armed_at IS NULL)),
  CONSTRAINT camera_stream_inputs_record_check CHECK ((record_event_id IS NULL) = (record_at IS NULL)),
  CONSTRAINT camera_stream_inputs_version_check CHECK (version >= 1)
);
CREATE INDEX camera_stream_inputs_ref_idx ON camera_stream_inputs (provider, input_ref);

CREATE TABLE camera_stream_windows (
  id           uuid PRIMARY KEY,                     -- vsw_…
  tenant_id    uuid NOT NULL,
  scope_id     uuid NOT NULL,
  scope_path   ltree NOT NULL,                       -- the camera's scope
  camera_id    uuid NOT NULL,
  event_id     uuid NOT NULL,                        -- the session it recorded
  armed_at     timestamptz NOT NULL,
  stopped_at   timestamptz,
  stop_reason  text,                                 -- a hold word, session_over, removed or stop_failed
  checked_in   int NOT NULL,                         -- how many were checked in when the gate armed (a count only)
  CONSTRAINT camera_stream_windows_window_check CHECK (stopped_at IS NULL OR stopped_at >= armed_at),
  CONSTRAINT camera_stream_windows_stop_check CHECK ((stopped_at IS NULL) = (stop_reason IS NULL)),
  CONSTRAINT camera_stream_windows_reason_check CHECK (char_length(coalesce(stop_reason, '')) <= 40),
  CONSTRAINT camera_stream_windows_count_check CHECK (checked_in >= 1)
);
CREATE INDEX camera_stream_windows_camera_idx ON camera_stream_windows (tenant_id, camera_id, armed_at DESC);
CREATE INDEX camera_stream_windows_event_idx ON camera_stream_windows (tenant_id, event_id);

-- A live input no camera uses any more (a new key was made, or the camera was removed): switched off at once, kept
-- until its recordings reach the 30-day rule, then deleted with them by the daily retention.
CREATE TABLE camera_stream_retired (
  id          uuid PRIMARY KEY,                      -- vsi_… (the input's own id)
  tenant_id   uuid NOT NULL,
  camera_id   uuid NOT NULL,
  provider    text NOT NULL,
  input_ref   text NOT NULL,
  retired_at  timestamptz NOT NULL,
  reason      text NOT NULL,                         -- new_key | removed
  CONSTRAINT camera_stream_retired_reason_check CHECK (reason IN ('new_key', 'removed')),
  CONSTRAINT camera_stream_retired_words_check CHECK (
    char_length(provider) BETWEEN 1 AND 40 AND char_length(input_ref) BETWEEN 1 AND 200
  )
);
CREATE INDEX camera_stream_retired_age_idx ON camera_stream_retired (tenant_id, retired_at);

-- The write-ahead marker of an arm in flight (DPIA addendum section 8, S2): committed in its own transaction before
-- the provider is asked to record, deleted in the transaction that writes the arm into camera_stream_inputs. Only the
-- gate step holding the input's row lock writes or deletes one (no foreign key: the insert must not wait on that
-- lock), so a step that holds the lock and still finds one knows an arm never reached the rows and stops it first.
CREATE TABLE camera_stream_arm_intents (
  id           uuid PRIMARY KEY,                     -- vsi_… (the input's own id: one arm in flight per input)
  tenant_id    uuid NOT NULL,
  camera_id    uuid NOT NULL,
  input_ref    text NOT NULL,                        -- the provider's reference for the input; never a key
  event_id     uuid NOT NULL,                        -- the session the arm was for
  written_at   timestamptz NOT NULL,
  CONSTRAINT camera_stream_arm_intents_words_check CHECK (char_length(input_ref) BETWEEN 1 AND 200)
);

-- camera_stream_retired: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS camera_stream_retired_tenant_idx ON camera_stream_retired (tenant_id);
ALTER TABLE camera_stream_retired ENABLE ROW LEVEL SECURITY;
ALTER TABLE camera_stream_retired FORCE ROW LEVEL SECURITY;
CREATE POLICY camera_stream_retired_tenant_isolation ON camera_stream_retired
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY camera_stream_retired_migration_bypass ON camera_stream_retired
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- camera_phone_codes: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS camera_phone_codes_tenant_idx ON camera_phone_codes (tenant_id);
CREATE INDEX IF NOT EXISTS camera_phone_codes_scope_path_gist ON camera_phone_codes USING GIST (scope_path);
ALTER TABLE camera_phone_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE camera_phone_codes FORCE ROW LEVEL SECURITY;
CREATE POLICY camera_phone_codes_tenant_isolation ON camera_phone_codes
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY camera_phone_codes_migration_bypass ON camera_phone_codes
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- camera_stream_inputs: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS camera_stream_inputs_tenant_idx ON camera_stream_inputs (tenant_id);
ALTER TABLE camera_stream_inputs ENABLE ROW LEVEL SECURITY;
ALTER TABLE camera_stream_inputs FORCE ROW LEVEL SECURITY;
CREATE POLICY camera_stream_inputs_tenant_isolation ON camera_stream_inputs
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY camera_stream_inputs_migration_bypass ON camera_stream_inputs
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- camera_stream_windows: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS camera_stream_windows_tenant_idx ON camera_stream_windows (tenant_id);
CREATE INDEX IF NOT EXISTS camera_stream_windows_scope_path_gist ON camera_stream_windows USING GIST (scope_path);
ALTER TABLE camera_stream_windows ENABLE ROW LEVEL SECURITY;
ALTER TABLE camera_stream_windows FORCE ROW LEVEL SECURITY;
CREATE POLICY camera_stream_windows_tenant_isolation ON camera_stream_windows
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY camera_stream_windows_migration_bypass ON camera_stream_windows
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- camera_stream_arm_intents: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS camera_stream_arm_intents_tenant_idx ON camera_stream_arm_intents (tenant_id);
ALTER TABLE camera_stream_arm_intents ENABLE ROW LEVEL SECURITY;
ALTER TABLE camera_stream_arm_intents FORCE ROW LEVEL SECURITY;
CREATE POLICY camera_stream_arm_intents_tenant_isolation ON camera_stream_arm_intents
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY camera_stream_arm_intents_migration_bypass ON camera_stream_arm_intents
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
