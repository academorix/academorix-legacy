-- safety: the care read model (athletes, guardians, teams, staff, directory, DSL rota), pickup
-- authorisations + one-time codes (hash only) + the gate log, the session timeline, the consent
-- center, the access log, safeguarding cases (restricted), staff credentials, ratio / pickup /
-- autonomy policy, incidents + return-to-play, emergency broadcasts + roll-call.
-- Tenant isolation: RLS ENABLE + FORCE, policy on app.tenant_id (template: @academorix/db
-- tenantTableSql). `safeguarding_cases` adds a RESTRICTIVE policy: rows are visible only inside a
-- transaction that set `app.safeguarding = 'on'` after the DSL-rota check, so no other code path
-- (a join, a report, an ad-hoc query) can ever read a case. `known_tenants` is global by design.

-- ─── global by design (ids only) ────────────────────────────────────────────────────────────
-- Tenants this service has seen; the credential-expiry cron iterates it.
CREATE TABLE known_tenants (
  tenant_id     uuid PRIMARY KEY,
  first_seen_at timestamptz NOT NULL
);

-- ─── read model (fed by people's events and the internal sync endpoints) ──────────────────────
CREATE TABLE athletes (
  id               uuid PRIMARY KEY,                -- ath_…
  tenant_id        uuid NOT NULL,
  scope_path       text NOT NULL,                   -- the athlete's home node (console coverage)
  first_name       text NOT NULL,                   -- PII
  last_name        text NOT NULL,                   -- PII
  date_of_birth    text NOT NULL,                   -- PII; YYYY-MM-DD (ratio, autonomy, minors)
  photo_url        text NULL,
  status           text NOT NULL,                   -- active | archived …
  athlete_user_id  uuid NULL,                       -- the athlete's own login, when they have one
  medical_alert    boolean NOT NULL DEFAULT false,  -- a flag only, from medical-status-changed
  updated_at       timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS athletes_tenant_idx ON athletes (tenant_id);
ALTER TABLE athletes ENABLE ROW LEVEL SECURITY;
ALTER TABLE athletes FORCE ROW LEVEL SECURITY;
CREATE POLICY athletes_tenant_isolation ON athletes
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY athletes_migration_bypass ON athletes
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

CREATE TABLE athlete_guardians (
  athlete_id  uuid NOT NULL,
  user_id     uuid NOT NULL,
  tenant_id   uuid NOT NULL,
  is_primary  boolean NOT NULL,
  updated_at  timestamptz NOT NULL,
  PRIMARY KEY (athlete_id, user_id)
);
CREATE INDEX athlete_guardians_user_idx ON athlete_guardians (user_id);
CREATE INDEX IF NOT EXISTS athlete_guardians_tenant_idx ON athlete_guardians (tenant_id);
ALTER TABLE athlete_guardians ENABLE ROW LEVEL SECURITY;
ALTER TABLE athlete_guardians FORCE ROW LEVEL SECURITY;
CREATE POLICY athlete_guardians_tenant_isolation ON athlete_guardians
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY athlete_guardians_migration_bypass ON athlete_guardians
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

CREATE TABLE athlete_teams (
  athlete_id  uuid NOT NULL,
  team_id     uuid NOT NULL,
  tenant_id   uuid NOT NULL,
  team_name   text NOT NULL,
  team_path   text NOT NULL,                        -- the team's scope path (own-teams checks)
  updated_at  timestamptz NOT NULL,
  PRIMARY KEY (athlete_id, team_id)
);
CREATE INDEX athlete_teams_team_idx ON athlete_teams (team_id);
CREATE INDEX IF NOT EXISTS athlete_teams_tenant_idx ON athlete_teams (tenant_id);
ALTER TABLE athlete_teams ENABLE ROW LEVEL SECURITY;
ALTER TABLE athlete_teams FORCE ROW LEVEL SECURITY;
CREATE POLICY athlete_teams_tenant_isolation ON athlete_teams
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY athlete_teams_migration_bypass ON athlete_teams
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

CREATE TABLE directory (
  tenant_id   uuid NOT NULL,
  user_id     uuid NOT NULL,
  name        text NOT NULL,                        -- PII: display name
  kind        text NOT NULL,                        -- staff | guardian | athlete
  office      boolean NOT NULL DEFAULT false,       -- families may write to them ("the office")
  updated_at  timestamptz NOT NULL,
  PRIMARY KEY (tenant_id, user_id)
);
CREATE INDEX IF NOT EXISTS directory_tenant_idx ON directory (tenant_id);
ALTER TABLE directory ENABLE ROW LEVEL SECURITY;
ALTER TABLE directory FORCE ROW LEVEL SECURITY;
CREATE POLICY directory_tenant_isolation ON directory
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY directory_migration_bypass ON directory
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

CREATE TABLE staff (
  id                  uuid PRIMARY KEY,             -- stf_…
  tenant_id           uuid NOT NULL,
  user_id             uuid NULL,
  name                text NOT NULL,                -- PII
  title               text NOT NULL,                -- head_coach | coach | …
  team_ids            text[] NOT NULL DEFAULT '{}', -- public team ids
  assignment_blocked  text NULL,                    -- set by the credential cron / saves
  updated_at          timestamptz NOT NULL
);
CREATE INDEX staff_user_idx ON staff (user_id);
CREATE INDEX IF NOT EXISTS staff_tenant_idx ON staff (tenant_id);
ALTER TABLE staff ENABLE ROW LEVEL SECURITY;
ALTER TABLE staff FORCE ROW LEVEL SECURITY;
CREATE POLICY staff_tenant_isolation ON staff
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY staff_migration_bypass ON staff
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

CREATE TABLE dsl_rota (
  tenant_id   uuid NOT NULL,
  user_id     uuid NOT NULL,
  name        text NOT NULL,
  updated_at  timestamptz NOT NULL,
  PRIMARY KEY (tenant_id, user_id)
);
CREATE INDEX IF NOT EXISTS dsl_rota_tenant_idx ON dsl_rota (tenant_id);
ALTER TABLE dsl_rota ENABLE ROW LEVEL SECURITY;
ALTER TABLE dsl_rota FORCE ROW LEVEL SECURITY;
CREATE POLICY dsl_rota_tenant_isolation ON dsl_rota
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY dsl_rota_migration_bypass ON dsl_rota
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- ─── pickup ──────────────────────────────────────────────────────────────────────────────────
CREATE TABLE pickup_authorisations (
  id                uuid PRIMARY KEY,               -- pka_…
  tenant_id         uuid NOT NULL,
  athlete_id        uuid NOT NULL,
  name              text NOT NULL,                  -- PII
  relationship      text NOT NULL,
  phone             text NULL,                      -- PII; never shown to coaches
  photo_ref         text NULL,                      -- object-storage key, never a public URL
  is_guardian       boolean NOT NULL,
  guardian_user_id  uuid NULL,                      -- set for a guardian's own row
  valid_from        text NOT NULL,
  valid_until       text NULL,
  days              jsonb NULL,                     -- weekdays 0–6, or null = any day
  added_by          uuid NOT NULL,
  added_at          timestamptz NOT NULL,
  revoked_at        timestamptz NULL
);
CREATE INDEX pickup_authorisations_athlete_idx ON pickup_authorisations (athlete_id);
CREATE INDEX IF NOT EXISTS pickup_authorisations_tenant_idx ON pickup_authorisations (tenant_id);
ALTER TABLE pickup_authorisations ENABLE ROW LEVEL SECURITY;
ALTER TABLE pickup_authorisations FORCE ROW LEVEL SECURITY;
CREATE POLICY pickup_authorisations_tenant_isolation ON pickup_authorisations
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY pickup_authorisations_migration_bypass ON pickup_authorisations
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

CREATE TABLE pickup_codes (
  id                uuid PRIMARY KEY,               -- pkc_…
  tenant_id         uuid NOT NULL,
  athlete_id        uuid NOT NULL,
  authorisation_id  uuid NULL,
  code_hash         text NOT NULL,                  -- HMAC-SHA-256 of the 6 digits; the code itself is never stored
  code_hint         text NOT NULL,                  -- last 2 digits, for the guardian's list
  issued_by         uuid NOT NULL,
  issued_at         timestamptz NOT NULL,
  expires_at        timestamptz NOT NULL,
  used_at           timestamptz NULL,
  cancelled_at      timestamptz NULL
);
CREATE INDEX pickup_codes_hash_idx ON pickup_codes (tenant_id, code_hash);
CREATE INDEX pickup_codes_athlete_idx ON pickup_codes (athlete_id);
CREATE INDEX IF NOT EXISTS pickup_codes_tenant_idx ON pickup_codes (tenant_id);
ALTER TABLE pickup_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE pickup_codes FORCE ROW LEVEL SECURITY;
CREATE POLICY pickup_codes_tenant_isolation ON pickup_codes
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY pickup_codes_migration_bypass ON pickup_codes
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

CREATE TABLE pickup_events (
  id                uuid PRIMARY KEY,               -- pke_…
  tenant_id         uuid NOT NULL,
  athlete_id        uuid NOT NULL,
  event_id          uuid NULL,
  event_title       text NULL,
  outcome           text NOT NULL,                  -- released | blocked
  method            text NOT NULL,                  -- code | list | unknown
  collector_name    text NOT NULL,                  -- PII (or the description of an unknown person)
  authorisation_id  uuid NULL,
  code_hint         text NULL,
  verified_by       uuid NOT NULL,
  verified_by_name  text NOT NULL,
  at                timestamptz NOT NULL,
  reason            text NOT NULL
);
CREATE INDEX pickup_events_athlete_idx ON pickup_events (athlete_id);
CREATE INDEX IF NOT EXISTS pickup_events_tenant_idx ON pickup_events (tenant_id);
ALTER TABLE pickup_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE pickup_events FORCE ROW LEVEL SECURITY;
CREATE POLICY pickup_events_tenant_isolation ON pickup_events
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY pickup_events_migration_bypass ON pickup_events
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
CREATE OR REPLACE FUNCTION pickup_events_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'pickup_events is append-only'; END $$;
CREATE TRIGGER pickup_events_no_update BEFORE UPDATE OR DELETE ON pickup_events FOR EACH ROW EXECUTE FUNCTION pickup_events_append_only();
CREATE TRIGGER pickup_events_no_truncate BEFORE TRUNCATE ON pickup_events FOR EACH STATEMENT EXECUTE FUNCTION pickup_events_append_only();

-- ─── session timeline ────────────────────────────────────────────────────────────────────────
CREATE TABLE timeline_marks (
  event_id    uuid NOT NULL,
  athlete_id  uuid NOT NULL,
  stage       text NOT NULL,                        -- arrived | checked_in | running | ended | picked_up
  tenant_id   uuid NOT NULL,
  at          timestamptz NOT NULL,
  by_user     uuid NOT NULL,
  note        text NULL,
  PRIMARY KEY (event_id, athlete_id, stage)
);
CREATE INDEX timeline_marks_athlete_idx ON timeline_marks (athlete_id);
CREATE INDEX IF NOT EXISTS timeline_marks_tenant_idx ON timeline_marks (tenant_id);
ALTER TABLE timeline_marks ENABLE ROW LEVEL SECURITY;
ALTER TABLE timeline_marks FORCE ROW LEVEL SECURITY;
CREATE POLICY timeline_marks_tenant_isolation ON timeline_marks
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY timeline_marks_migration_bypass ON timeline_marks
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
CREATE OR REPLACE FUNCTION timeline_marks_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'timeline_marks is append-only'; END $$;
CREATE TRIGGER timeline_marks_no_update BEFORE UPDATE OR DELETE ON timeline_marks FOR EACH ROW EXECUTE FUNCTION timeline_marks_append_only();
CREATE TRIGGER timeline_marks_no_truncate BEFORE TRUNCATE ON timeline_marks FOR EACH STATEMENT EXECUTE FUNCTION timeline_marks_append_only();

CREATE TABLE session_starts (
  event_id    uuid PRIMARY KEY,
  tenant_id   uuid NOT NULL,
  started_at  timestamptz NOT NULL,
  started_by  uuid NOT NULL
);
CREATE INDEX IF NOT EXISTS session_starts_tenant_idx ON session_starts (tenant_id);
ALTER TABLE session_starts ENABLE ROW LEVEL SECURITY;
ALTER TABLE session_starts FORCE ROW LEVEL SECURITY;
CREATE POLICY session_starts_tenant_isolation ON session_starts
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY session_starts_migration_bypass ON session_starts
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- ─── consent center + access log (append-only) ───────────────────────────────────────────────
CREATE TABLE consents (
  id          uuid PRIMARY KEY,                     -- cns_…
  tenant_id   uuid NOT NULL,
  athlete_id  uuid NOT NULL,
  kind        text NOT NULL,                        -- photo | video | medical_sharing | data_sharing | marketing
  granted     boolean NOT NULL,
  by_user     uuid NOT NULL,
  by_name     text NOT NULL,
  at          timestamptz NOT NULL,
  note        text NULL
);
CREATE INDEX consents_athlete_idx ON consents (athlete_id);
CREATE INDEX IF NOT EXISTS consents_tenant_idx ON consents (tenant_id);
ALTER TABLE consents ENABLE ROW LEVEL SECURITY;
ALTER TABLE consents FORCE ROW LEVEL SECURITY;
CREATE POLICY consents_tenant_isolation ON consents
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY consents_migration_bypass ON consents
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
CREATE OR REPLACE FUNCTION consents_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'consents is append-only'; END $$;
CREATE TRIGGER consents_no_update BEFORE UPDATE OR DELETE ON consents FOR EACH ROW EXECUTE FUNCTION consents_append_only();
CREATE TRIGGER consents_no_truncate BEFORE TRUNCATE ON consents FOR EACH STATEMENT EXECUTE FUNCTION consents_append_only();

CREATE TABLE access_log (
  id             uuid PRIMARY KEY,                  -- alg_…
  tenant_id      uuid NOT NULL,
  athlete_id     uuid NOT NULL,
  actor_user_id  uuid NOT NULL,
  actor_name     text NOT NULL,
  actor_role     text NOT NULL,
  resource       text NOT NULL,                     -- profile | medical_card | photos | documents | incident | safeguarding_case
  action         text NOT NULL,                     -- view | edit | export
  at             timestamptz NOT NULL,
  reason         text NOT NULL,
  event_id       uuid NULL
);
CREATE INDEX access_log_athlete_idx ON access_log (athlete_id, at);
CREATE INDEX IF NOT EXISTS access_log_tenant_idx ON access_log (tenant_id);
ALTER TABLE access_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE access_log FORCE ROW LEVEL SECURITY;
CREATE POLICY access_log_tenant_isolation ON access_log
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY access_log_migration_bypass ON access_log
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
CREATE OR REPLACE FUNCTION access_log_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'access_log is append-only'; END $$;
CREATE TRIGGER access_log_no_update BEFORE UPDATE OR DELETE ON access_log FOR EACH ROW EXECUTE FUNCTION access_log_append_only();
CREATE TRIGGER access_log_no_truncate BEFORE TRUNCATE ON access_log FOR EACH STATEMENT EXECUTE FUNCTION access_log_append_only();

-- ─── safeguarding (restricted) ───────────────────────────────────────────────────────────────
CREATE TABLE safeguarding_cases (
  id                uuid PRIMARY KEY,               -- sgc_…
  tenant_id         uuid NOT NULL,
  reference         text NOT NULL,                  -- SG-2026-014
  athlete_id        uuid NOT NULL,
  category          text NOT NULL,
  severity          text NOT NULL,
  summary           text NOT NULL,                  -- special category
  raised_by         uuid NOT NULL,
  raised_by_name    text NOT NULL,
  raised_at         timestamptz NOT NULL,
  status            text NOT NULL,
  assigned_to       uuid NULL,
  assigned_to_name  text NULL,
  restricted_to     text[] NOT NULL DEFAULT '{}',   -- extra readers (public user ids)
  reader_names      jsonb NOT NULL DEFAULT '{}',    -- user id → name for the readers list
  notes             jsonb NOT NULL DEFAULT '[]',    -- append-only in code
  closed_at         timestamptz NULL,
  version           int NOT NULL
);
CREATE UNIQUE INDEX safeguarding_cases_reference_idx ON safeguarding_cases (tenant_id, reference);
CREATE INDEX IF NOT EXISTS safeguarding_cases_tenant_idx ON safeguarding_cases (tenant_id);
ALTER TABLE safeguarding_cases ENABLE ROW LEVEL SECURITY;
ALTER TABLE safeguarding_cases FORCE ROW LEVEL SECURITY;
CREATE POLICY safeguarding_cases_tenant_isolation ON safeguarding_cases
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY safeguarding_cases_migration_bypass ON safeguarding_cases
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
CREATE POLICY safeguarding_cases_dsl_only ON safeguarding_cases AS RESTRICTIVE
  USING (current_setting('app.safeguarding', true) = 'on')
  WITH CHECK (current_setting('app.safeguarding', true) = 'on');

CREATE TABLE case_counters (
  tenant_id  uuid NOT NULL,
  year       int NOT NULL,
  seq        int NOT NULL,
  PRIMARY KEY (tenant_id, year)
);
CREATE INDEX IF NOT EXISTS case_counters_tenant_idx ON case_counters (tenant_id);
ALTER TABLE case_counters ENABLE ROW LEVEL SECURITY;
ALTER TABLE case_counters FORCE ROW LEVEL SECURITY;
CREATE POLICY case_counters_tenant_isolation ON case_counters
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY case_counters_migration_bypass ON case_counters
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- ─── credentials ─────────────────────────────────────────────────────────────────────────────
CREATE TABLE credentials (
  id               uuid PRIMARY KEY,                -- crd_…
  tenant_id        uuid NOT NULL,
  staff_id         uuid NOT NULL,
  kind             text NOT NULL,
  issuer           text NOT NULL,
  reference_last4  text NULL,                       -- masked; the certificate stays in documents
  issued_on        text NOT NULL,
  expires_on       text NOT NULL,
  verified_by      uuid NULL,
  recorded_at      timestamptz NOT NULL,
  reminded_days    jsonb NOT NULL DEFAULT '[]'      -- 30 / 14 / 7 / 0 reminders already sent
);
CREATE INDEX credentials_staff_idx ON credentials (staff_id);
CREATE INDEX IF NOT EXISTS credentials_tenant_idx ON credentials (tenant_id);
ALTER TABLE credentials ENABLE ROW LEVEL SECURITY;
ALTER TABLE credentials FORCE ROW LEVEL SECURITY;
CREATE POLICY credentials_tenant_isolation ON credentials
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY credentials_migration_bypass ON credentials
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- ─── policy ──────────────────────────────────────────────────────────────────────────────────
CREATE TABLE safety_settings (
  tenant_id      uuid PRIMARY KEY,
  ratio_rules    jsonb NOT NULL,
  pickup_policy  jsonb NOT NULL,
  autonomy       jsonb NOT NULL,
  region         text NOT NULL,
  version        int NOT NULL,
  updated_at     timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS safety_settings_tenant_idx ON safety_settings (tenant_id);
ALTER TABLE safety_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE safety_settings FORCE ROW LEVEL SECURITY;
CREATE POLICY safety_settings_tenant_isolation ON safety_settings
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY safety_settings_migration_bypass ON safety_settings
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- ─── incidents + return-to-play ──────────────────────────────────────────────────────────────
CREATE TABLE incidents (
  id                    uuid PRIMARY KEY,           -- inc_…
  tenant_id             uuid NOT NULL,
  athlete_id            uuid NOT NULL,
  event_id              uuid NULL,
  event_title           text NULL,
  kind                  text NOT NULL,
  occurred_at           timestamptz NOT NULL,
  location              text NOT NULL,
  body_part             text NULL,
  description           text NOT NULL,              -- special category (health)
  first_aid_given       text NOT NULL,
  suspected_concussion  boolean NOT NULL,
  outcome               text NOT NULL,
  reported_by           uuid NOT NULL,
  reported_by_name      text NOT NULL,
  reported_at           timestamptz NOT NULL,
  status                text NOT NULL,              -- awaiting_sign_off | signed_off | disputed
  sign_off              jsonb NULL,
  rtp                   jsonb NULL,                 -- the return-to-play plan (suspected concussion)
  version               int NOT NULL
);
CREATE INDEX incidents_athlete_idx ON incidents (athlete_id);
CREATE INDEX IF NOT EXISTS incidents_tenant_idx ON incidents (tenant_id);
ALTER TABLE incidents ENABLE ROW LEVEL SECURITY;
ALTER TABLE incidents FORCE ROW LEVEL SECURITY;
CREATE POLICY incidents_tenant_isolation ON incidents
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY incidents_migration_bypass ON incidents
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- ─── emergency broadcasts ────────────────────────────────────────────────────────────────────
CREATE TABLE emergency_broadcasts (
  id            uuid PRIMARY KEY,                   -- emb_…
  tenant_id     uuid NOT NULL,
  kind          text NOT NULL,
  title         text NOT NULL,
  message       text NOT NULL,
  event_ids     text[] NOT NULL DEFAULT '{}',
  sessions      jsonb NOT NULL DEFAULT '[]',        -- SessionRef snapshots
  sent_by       uuid NOT NULL,
  sent_by_name  text NOT NULL,
  sent_at       timestamptz NOT NULL,
  closed_at     timestamptz NULL
);
CREATE INDEX IF NOT EXISTS emergency_broadcasts_tenant_idx ON emergency_broadcasts (tenant_id);
ALTER TABLE emergency_broadcasts ENABLE ROW LEVEL SECURITY;
ALTER TABLE emergency_broadcasts FORCE ROW LEVEL SECURITY;
CREATE POLICY emergency_broadcasts_tenant_isolation ON emergency_broadcasts
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY emergency_broadcasts_migration_bypass ON emergency_broadcasts
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

CREATE TABLE emergency_recipients (
  broadcast_id  uuid NOT NULL,
  user_id       uuid NOT NULL,
  tenant_id     uuid NOT NULL,
  name          text NOT NULL,
  role          text NOT NULL,                      -- guardian | staff | athlete
  athlete_ids   text[] NOT NULL DEFAULT '{}',
  ack_at        timestamptz NULL,
  ack_status    text NULL,                          -- safe | need_help
  ack_note      text NULL,
  PRIMARY KEY (broadcast_id, user_id)
);
CREATE INDEX emergency_recipients_user_idx ON emergency_recipients (user_id);
CREATE INDEX IF NOT EXISTS emergency_recipients_tenant_idx ON emergency_recipients (tenant_id);
ALTER TABLE emergency_recipients ENABLE ROW LEVEL SECURITY;
ALTER TABLE emergency_recipients FORCE ROW LEVEL SECURITY;
CREATE POLICY emergency_recipients_tenant_isolation ON emergency_recipients
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY emergency_recipients_migration_bypass ON emergency_recipients
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
