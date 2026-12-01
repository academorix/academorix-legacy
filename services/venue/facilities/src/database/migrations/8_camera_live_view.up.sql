-- facilities: the coach live view (ACA-2833, Cameras 4; ADR 0081; DPIA addendum
-- apps/academorix/docs/src/internal/policies/dpia-venue-recorder-addendum-2026-11-29.md section 7), behind venue.cameras.available (platform),
-- venue.cameras and venue.cameras.liveView (the academy's switches), all off everywhere.
--
-- A live view is a short grant (two minutes, renewed by the coach's app and decided again each time) for one coach,
-- one camera and the armed session running in its space. No row holds a picture, a frame, a name, a check-in or a
-- consent answer: ids, times, the way (venue | remote), a reason word and a SHA-256 of the one-time venue ticket.
-- A live input is the streaming provider's reference for one camera (no stream key: the ingest address is read from
-- the provider when the recorder needs it and is never stored).

ALTER TABLE venue_recorders ADD COLUMN live_venue_url text;  -- https on a private address or .local, as the box says
ALTER TABLE venue_recorders ADD CONSTRAINT venue_recorders_live_url_check
  CHECK (live_venue_url IS NULL OR (char_length(live_venue_url) <= 200 AND live_venue_url LIKE 'https://%'));

CREATE TABLE camera_live_views (
  id                 uuid PRIMARY KEY,               -- vlv_…
  tenant_id          uuid NOT NULL,
  scope_id           uuid NOT NULL,
  scope_path         ltree NOT NULL,                 -- the camera's scope
  camera_id          uuid NOT NULL,
  recorder_id        uuid,
  event_id           uuid NOT NULL,                  -- the armed session it was opened for
  user_id            uuid NOT NULL,                  -- the coach who opened it (the only one who may renew or end it)
  way_venue          boolean NOT NULL,               -- the venue way was given (last grant)
  way_remote         boolean NOT NULL,               -- the remote way was given (last grant)
  opened_at          timestamptz NOT NULL,
  valid_until        timestamptz NOT NULL,
  renewed_at         timestamptz,
  ended_at           timestamptz,
  end_reason         text,                           -- ended | a hold word | expired
  ticket_hash        text,                           -- hex SHA-256 of the one-time venue ticket last given
  ticket_expires_at  timestamptz,
  ticket_used_at     timestamptz,
  created_at         timestamptz NOT NULL,
  updated_at         timestamptz NOT NULL,
  CONSTRAINT camera_live_views_ways_check CHECK (way_venue OR way_remote),
  CONSTRAINT camera_live_views_window_check CHECK (valid_until > opened_at),
  CONSTRAINT camera_live_views_end_check CHECK ((ended_at IS NULL) = (end_reason IS NULL)),
  CONSTRAINT camera_live_views_ticket_check CHECK (
    (ticket_hash IS NULL AND ticket_expires_at IS NULL)
    OR (ticket_hash ~ '^[0-9a-f]{64}$' AND ticket_expires_at IS NOT NULL)
  ),
  CONSTRAINT camera_live_views_reason_check CHECK (char_length(coalesce(end_reason, '')) <= 40)
);
CREATE UNIQUE INDEX camera_live_views_ticket_unique ON camera_live_views (ticket_hash) WHERE ticket_hash IS NOT NULL;
CREATE INDEX camera_live_views_open_idx ON camera_live_views (tenant_id, camera_id, valid_until) WHERE ended_at IS NULL;
CREATE INDEX camera_live_views_retention_idx ON camera_live_views (tenant_id, opened_at);

CREATE TABLE camera_live_inputs (
  id          uuid PRIMARY KEY,                      -- vli_…
  tenant_id   uuid NOT NULL,
  camera_id   uuid NOT NULL,                         -- the camera (vcm_…): one input per camera
  provider    text NOT NULL,                         -- the provider's key (fake under test)
  input_ref   text NOT NULL,                         -- the provider's reference for the input; never a key
  created_at  timestamptz NOT NULL,
  CONSTRAINT camera_live_inputs_camera_unique UNIQUE (camera_id),
  CONSTRAINT camera_live_inputs_words_check CHECK (
    char_length(provider) BETWEEN 1 AND 40 AND char_length(input_ref) BETWEEN 1 AND 200
  )
);

-- camera_live_views: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS camera_live_views_tenant_idx ON camera_live_views (tenant_id);
CREATE INDEX IF NOT EXISTS camera_live_views_scope_path_gist ON camera_live_views USING GIST (scope_path);
ALTER TABLE camera_live_views ENABLE ROW LEVEL SECURITY;
ALTER TABLE camera_live_views FORCE ROW LEVEL SECURITY;
CREATE POLICY camera_live_views_tenant_isolation ON camera_live_views
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY camera_live_views_migration_bypass ON camera_live_views
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- camera_live_inputs: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS camera_live_inputs_tenant_idx ON camera_live_inputs (tenant_id);
ALTER TABLE camera_live_inputs ENABLE ROW LEVEL SECURITY;
ALTER TABLE camera_live_inputs FORCE ROW LEVEL SECURITY;
CREATE POLICY camera_live_inputs_tenant_isolation ON camera_live_inputs
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY camera_live_inputs_migration_bypass ON camera_live_inputs
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
