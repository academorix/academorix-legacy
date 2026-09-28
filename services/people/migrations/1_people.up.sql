-- people: athletes, guardians, documents, enrollments, transfers, local read models of teams
-- and trial sessions, and the enrollment / CRM pipeline (leads, trials, registrations,
-- waitlists, offers).
-- Tenant isolation: every table except sweep_schedule has tenant_id, RLS ENABLE + FORCE and a
-- policy on app.tenant_id (template: @academorix/db tenantTableSql). Scoped tables carry
-- scope_id + scope_path (GiST) and follow `scope-changed` moves.
-- PII: athletes (children's names, dates of birth, medical notes), guardians (contact details),
-- athlete_documents (document numbers — stored in full, only ever returned masked),
-- registrations / leads / waitlist_entries / offers (child + contact snapshots).

CREATE EXTENSION IF NOT EXISTS ltree;

CREATE TABLE athletes (
  id             uuid PRIMARY KEY,               -- UUIDv7; public id ath_…
  tenant_id      uuid NOT NULL,
  scope_id       uuid NOT NULL,                  -- branch of the first placement (root while unplaced)
  scope_path     ltree NOT NULL,
  first_name     text NOT NULL,                  -- PII (a child's name)
  last_name      text NOT NULL,                  -- PII
  date_of_birth  date NOT NULL,                  -- PII; drives age groups and guardianship (< 18)
  gender         text NOT NULL,                  -- male | female
  photo_url      text NULL,
  status         text NOT NULL,                  -- active | suspended | archived (never deleted)
  person_id      uuid NULL,                      -- cross-academy Academorix ID link (per_…)
  medical_notes  text NULL,                      -- special category: staff-only, never in lists
  user_id        uuid NULL,                      -- the athlete's own login (self access)
  payer_user_id  uuid NULL,                      -- payer asked for on the first membership request
  created_by     uuid NULL,
  created_at     timestamptz NOT NULL,
  updated_at     timestamptz NOT NULL
);
CREATE INDEX athletes_name_idx ON athletes (tenant_id, last_name, first_name);
CREATE INDEX athletes_user_idx ON athletes (tenant_id, user_id) WHERE user_id IS NOT NULL;

CREATE TABLE athlete_status_changes (
  id          uuid PRIMARY KEY,                  -- public id asc_…; append-only
  tenant_id   uuid NOT NULL,
  athlete_id  uuid NOT NULL,
  from_status text NOT NULL,
  to_status   text NOT NULL,
  action      text NOT NULL,                     -- suspend | reactivate | archive
  reason      text NULL,                         -- required for suspend / archive
  at          timestamptz NOT NULL,
  by_user_id  uuid NULL,
  by_name     text NOT NULL
);
CREATE INDEX athlete_status_changes_athlete_idx ON athlete_status_changes (tenant_id, athlete_id, at);

CREATE TABLE guardians (
  tenant_id  uuid NOT NULL,
  user_id    uuid NOT NULL,                      -- the identity user (their login)
  first_name text NOT NULL,                      -- PII
  last_name  text NOT NULL,                      -- PII
  email      text NOT NULL,                      -- PII
  phone      text NULL,                          -- PII
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  PRIMARY KEY (tenant_id, user_id)
);

CREATE TABLE guardian_links (
  tenant_id     uuid NOT NULL,
  athlete_id    uuid NOT NULL,
  user_id       uuid NOT NULL,
  relationship  text NOT NULL,                   -- mother | father | guardian | other
  is_primary    boolean NOT NULL,                -- exactly one per athlete; always contact_order 1
  contact_order integer NOT NULL,                -- 1 = called first
  consents      jsonb NOT NULL,                  -- this guardian's decision per kind (photo, medical, transport)
  consent_log   jsonb NOT NULL,                  -- who recorded each decision and when
  custody_note  text NULL,                       -- sensitive: staff-only
  can_pick_up   boolean NOT NULL,
  communication jsonb NOT NULL,                  -- channels in order + language
  created_at    timestamptz NOT NULL,
  updated_at    timestamptz NOT NULL,
  PRIMARY KEY (athlete_id, user_id)
);
CREATE INDEX guardian_links_user_idx ON guardian_links (tenant_id, user_id);

CREATE TABLE athlete_documents (
  id                uuid PRIMARY KEY,            -- public id doc_…
  tenant_id         uuid NOT NULL,
  athlete_id        uuid NOT NULL,
  type              text NOT NULL,               -- passport | national_id | medical_form | …
  label             text NULL,
  number            text NULL,                   -- PII: stored in full, returned only masked
  issued_on         date NULL,
  expires_on        date NULL,
  verified_by       uuid NULL,
  verified_by_name  text NULL,
  verified_at       timestamptz NULL,
  uploaded_by       uuid NOT NULL,
  uploaded_by_name  text NOT NULL,
  uploaded_at       timestamptz NOT NULL,
  file_id           text NULL,                   -- set by Documents & Media
  rejected_by       uuid NULL,
  rejected_at       timestamptz NULL,
  rejection_reason  text NULL,
  updated_at        timestamptz NOT NULL
);
CREATE INDEX athlete_documents_athlete_idx ON athlete_documents (tenant_id, athlete_id);

CREATE TABLE enrollments (
  id                    uuid PRIMARY KEY,        -- public id enr_…; never deleted
  tenant_id             uuid NOT NULL,
  scope_id              uuid NOT NULL,           -- the team's scope node
  scope_path            ltree NOT NULL,
  athlete_id            uuid NOT NULL,
  team_id               uuid NOT NULL,
  season_id             uuid NOT NULL,
  sport_key             text NOT NULL,
  squad_role            text NOT NULL,           -- player | captain | trialist
  jersey_number         integer NULL,            -- unique among a team's active enrollments
  started_on            date NOT NULL,
  ended_on              date NULL,
  end_reason            text NULL,               -- transfer | left | season_end | removed | archived | other
  transfer_id           uuid NULL,
  attribute_set_version integer NOT NULL,
  attributes            jsonb NOT NULL,          -- skill-card values
  created_by            uuid NULL,
  created_at            timestamptz NOT NULL,
  updated_at            timestamptz NOT NULL
);
CREATE INDEX enrollments_athlete_idx ON enrollments (tenant_id, athlete_id);
CREATE INDEX enrollments_team_active_idx ON enrollments (tenant_id, team_id) WHERE ended_on IS NULL;
CREATE UNIQUE INDEX enrollments_one_active_per_team ON enrollments (athlete_id, team_id) WHERE ended_on IS NULL;
CREATE UNIQUE INDEX enrollments_jersey_per_team ON enrollments (team_id, jersey_number) WHERE ended_on IS NULL AND jersey_number IS NOT NULL;

CREATE TABLE transfers (
  id                    uuid PRIMARY KEY,        -- public id trf_…
  tenant_id             uuid NOT NULL,
  scope_id              uuid NOT NULL,           -- the source team's node
  scope_path            ltree NOT NULL,
  athlete_id            uuid NOT NULL,
  kind                  text NOT NULL,           -- team | branch
  from_enrollment_id    uuid NOT NULL,
  from_team_id          uuid NOT NULL,
  to_team_id            uuid NOT NULL,
  from_branch_scope_id  uuid NOT NULL,
  to_branch_scope_id    uuid NOT NULL,
  effective_on          date NOT NULL,
  reason                text NOT NULL,
  carry_over            jsonb NOT NULL,
  status                text NOT NULL,           -- requested | approved | rejected | completed | cancelled
  requested_by          uuid NOT NULL,
  requested_by_name     text NOT NULL,
  requested_at          timestamptz NOT NULL,
  decided_by            uuid NULL,
  decided_by_name       text NULL,
  decided_at            timestamptz NULL,
  decision_note         text NULL,
  completed_by          uuid NULL,
  completed_at          timestamptz NULL,
  to_enrollment_id      uuid NULL
);
CREATE INDEX transfers_athlete_idx ON transfers (tenant_id, athlete_id);
CREATE INDEX transfers_open_idx ON transfers (tenant_id, status) WHERE status IN ('requested', 'approved');

CREATE TABLE team_refs (
  id                  uuid PRIMARY KEY,          -- public id tea_… (structure owns the team)
  tenant_id           uuid NOT NULL,
  scope_id            uuid NOT NULL,             -- the team's scope node
  scope_path          ltree NOT NULL,
  branch_scope_id     uuid NOT NULL,
  branch_path         text NOT NULL,
  branch_name         text NOT NULL,
  season_id           uuid NOT NULL,
  season_name         text NOT NULL,
  season_status       text NOT NULL,
  name                text NOT NULL,
  sport_key           text NOT NULL,
  age_group           text NOT NULL,
  level               text NOT NULL,
  capacity            integer NOT NULL,
  status              text NOT NULL,             -- active | archived
  age_rule            jsonb NULL,                -- the season's rule for the age group
  coach_user_ids      text[] NOT NULL DEFAULT '{}', -- active coach assignments (own-teams)
  plan                jsonb NULL,                -- default membership plan (commerce owns plans)
  registration_window jsonb NULL,                -- the open window, when any
  updated_at          timestamptz NOT NULL
);

CREATE TABLE trial_sessions (
  id          uuid PRIMARY KEY,                  -- public id evt_… (scheduling owns the session)
  tenant_id   uuid NOT NULL,
  scope_id    uuid NOT NULL,
  scope_path  ltree NOT NULL,
  team_id     uuid NULL,
  title       text NOT NULL,
  sport_key   text NOT NULL,
  branch_name text NOT NULL,
  venue       text NOT NULL,
  starts_at   timestamptz NOT NULL,
  ends_at     timestamptz NOT NULL,
  capacity    integer NOT NULL,
  status      text NOT NULL,                     -- scheduled | cancelled
  updated_at  timestamptz NOT NULL
);

CREATE TABLE leads (
  id                  uuid PRIMARY KEY,          -- public id led_…
  tenant_id           uuid NOT NULL,
  scope_id            uuid NOT NULL,             -- the lead's branch, or the root
  scope_path          ltree NOT NULL,
  stage               text NOT NULL,             -- new → contacted → trial_booked → trial_done → offer → won | lost
  source              text NOT NULL,
  source_detail       text NULL,
  referred_by_user_id uuid NULL,
  referred_by_name    text NULL,
  contact             jsonb NOT NULL,            -- PII: name, email, phone
  child               jsonb NULL,                -- PII: first name, date of birth
  sport_key           text NULL,
  branch_scope_id     uuid NULL,
  owner_user_id       uuid NULL,
  owner_name          text NULL,
  consent             jsonb NOT NULL,            -- marketing consent as given (never inferred)
  follow_up_on        date NULL,
  lost_reason         text NULL,
  trial_booking_id    uuid NULL,
  registration_id     uuid NULL,
  created_at          timestamptz NOT NULL,
  updated_at          timestamptz NOT NULL,
  stage_changed_at    timestamptz NOT NULL
);

CREATE TABLE lead_activities (
  id         uuid PRIMARY KEY,                   -- public id lac_…; append-only
  tenant_id  uuid NOT NULL,
  lead_id    uuid NOT NULL,
  kind       text NOT NULL,                      -- note | call | email | whatsapp | meeting | stage | trial | system
  body       text NOT NULL,
  at         timestamptz NOT NULL,
  by_user_id uuid NULL,
  by_name    text NULL,
  purpose    text NULL                           -- service | marketing (outbound messages)
);
CREATE INDEX lead_activities_lead_idx ON lead_activities (tenant_id, lead_id, at);

CREATE TABLE trial_bookings (
  id                uuid PRIMARY KEY,            -- public id tbk_…
  tenant_id         uuid NOT NULL,
  event_id          uuid NOT NULL,
  lead_id           uuid NULL,
  registration_id   uuid NULL,
  child_name        text NOT NULL,               -- PII
  status            text NOT NULL,               -- booked | attended | no_show | cancelled
  outcome           text NULL,
  note              text NULL,
  booked_at         timestamptz NOT NULL,
  booked_by_user_id uuid NULL
);
CREATE INDEX trial_bookings_event_idx ON trial_bookings (tenant_id, event_id);

CREATE TABLE registrations (
  id                 uuid PRIMARY KEY,           -- public id rgn_…
  tenant_id          uuid NOT NULL,
  scope_id           uuid NOT NULL,              -- preferred team's node, or the root
  scope_path         ltree NOT NULL,
  channel            text NOT NULL,              -- family_app | public_link | front_desk
  status             text NOT NULL,              -- submitted | in_review | accepted | waitlisted | declined | withdrawn
  submitted_at       timestamptz NOT NULL,
  child              jsonb NOT NULL,             -- PII: the child as the family entered it
  athlete_id         uuid NULL,
  guardian           jsonb NOT NULL,             -- PII: the requesting guardian
  sport_key          text NOT NULL,
  preferred_team_id  uuid NULL,
  window_id          text NULL,
  marketing_consent  boolean NOT NULL,
  message            text NULL,
  lead_id            uuid NULL,
  decided_at         timestamptz NULL,
  decided_by_user_id uuid NULL,
  decline_reason     text NULL,
  result             jsonb NULL                  -- what the decision produced (athlete, enrollment, entry)
);

CREATE TABLE waitlist_entries (
  id               uuid PRIMARY KEY,             -- public id wle_…
  tenant_id        uuid NOT NULL,
  scope_id         uuid NOT NULL,                -- the team's node
  scope_path       ltree NOT NULL,
  team_id          uuid NOT NULL,
  window_id        text NULL,
  registration_id  uuid NULL,
  athlete_id       uuid NULL,
  child            jsonb NOT NULL,               -- PII
  guardian_user_id uuid NOT NULL,
  guardian_name    text NOT NULL,                -- PII
  priority         text NOT NULL,                -- sibling | returning | standard
  status           text NOT NULL,                -- waiting | offered | placed | declined | lapsed | removed
  joined_at        timestamptz NOT NULL,
  offer_id         uuid NULL,
  note             text NULL,
  updated_at       timestamptz NOT NULL
);
CREATE INDEX waitlist_entries_team_idx ON waitlist_entries (tenant_id, team_id, status);

CREATE TABLE offers (
  id                 uuid PRIMARY KEY,           -- public id ofr_…
  tenant_id          uuid NOT NULL,
  scope_id           uuid NOT NULL,              -- the team's node
  scope_path         ltree NOT NULL,
  team_id            uuid NOT NULL,
  waitlist_entry_id  uuid NULL,
  registration_id    uuid NULL,
  athlete_id         uuid NULL,
  child              jsonb NOT NULL,             -- PII
  guardian_user_id   uuid NOT NULL,
  guardian_name      text NOT NULL,              -- PII
  origin             text NOT NULL,              -- auto | manual
  plan_id            uuid NULL,
  status             text NOT NULL,              -- sent | accepted | declined | expired | withdrawn
  sent_at            timestamptz NOT NULL,
  expires_at         timestamptz NOT NULL,       -- the sweep expires sent offers past this
  decided_at         timestamptz NULL,
  decided_by_user_id uuid NULL,
  reason             text NULL,
  invoice_id         uuid NULL,                  -- the first invoice (set when commerce reports it)
  enrollment_id      uuid NULL
);
CREATE INDEX offers_open_idx ON offers (tenant_id, expires_at) WHERE status = 'sent';

CREATE TABLE tenant_roots (
  tenant_id  uuid PRIMARY KEY,
  scope_id   uuid NOT NULL,                      -- the tenant's root scope node
  path       text NOT NULL,                      -- its ltree path (one label)
  updated_at timestamptz NOT NULL
);

-- Global by design: tenant ids + due times for the scheduled sweep. No tenant data.
CREATE TABLE sweep_schedule (
  tenant_id uuid PRIMARY KEY,
  due_at    timestamptz NOT NULL
);

-- RLS (tenantTableSql output per tenant-owned table; append-only history tables also get appendOnlySql)

CREATE INDEX IF NOT EXISTS athletes_tenant_idx ON athletes (tenant_id);
CREATE INDEX IF NOT EXISTS athletes_scope_path_gist ON athletes USING GIST (scope_path);
ALTER TABLE athletes ENABLE ROW LEVEL SECURITY;
ALTER TABLE athletes FORCE ROW LEVEL SECURITY;
CREATE POLICY athletes_tenant_isolation ON athletes
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY athletes_migration_bypass ON athletes
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

CREATE INDEX IF NOT EXISTS athlete_status_changes_tenant_idx ON athlete_status_changes (tenant_id);
ALTER TABLE athlete_status_changes ENABLE ROW LEVEL SECURITY;
ALTER TABLE athlete_status_changes FORCE ROW LEVEL SECURITY;
CREATE POLICY athlete_status_changes_tenant_isolation ON athlete_status_changes
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY athlete_status_changes_migration_bypass ON athlete_status_changes
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
CREATE OR REPLACE FUNCTION athlete_status_changes_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'athlete_status_changes is append-only'; END $$;
CREATE TRIGGER athlete_status_changes_no_update BEFORE UPDATE OR DELETE ON athlete_status_changes FOR EACH ROW EXECUTE FUNCTION athlete_status_changes_append_only();
CREATE TRIGGER athlete_status_changes_no_truncate BEFORE TRUNCATE ON athlete_status_changes FOR EACH STATEMENT EXECUTE FUNCTION athlete_status_changes_append_only();

CREATE INDEX IF NOT EXISTS guardians_tenant_idx ON guardians (tenant_id);
ALTER TABLE guardians ENABLE ROW LEVEL SECURITY;
ALTER TABLE guardians FORCE ROW LEVEL SECURITY;
CREATE POLICY guardians_tenant_isolation ON guardians
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY guardians_migration_bypass ON guardians
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

CREATE INDEX IF NOT EXISTS guardian_links_tenant_idx ON guardian_links (tenant_id);
ALTER TABLE guardian_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE guardian_links FORCE ROW LEVEL SECURITY;
CREATE POLICY guardian_links_tenant_isolation ON guardian_links
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY guardian_links_migration_bypass ON guardian_links
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

CREATE INDEX IF NOT EXISTS athlete_documents_tenant_idx ON athlete_documents (tenant_id);
ALTER TABLE athlete_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE athlete_documents FORCE ROW LEVEL SECURITY;
CREATE POLICY athlete_documents_tenant_isolation ON athlete_documents
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY athlete_documents_migration_bypass ON athlete_documents
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

CREATE INDEX IF NOT EXISTS enrollments_tenant_idx ON enrollments (tenant_id);
CREATE INDEX IF NOT EXISTS enrollments_scope_path_gist ON enrollments USING GIST (scope_path);
ALTER TABLE enrollments ENABLE ROW LEVEL SECURITY;
ALTER TABLE enrollments FORCE ROW LEVEL SECURITY;
CREATE POLICY enrollments_tenant_isolation ON enrollments
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY enrollments_migration_bypass ON enrollments
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

CREATE INDEX IF NOT EXISTS transfers_tenant_idx ON transfers (tenant_id);
CREATE INDEX IF NOT EXISTS transfers_scope_path_gist ON transfers USING GIST (scope_path);
ALTER TABLE transfers ENABLE ROW LEVEL SECURITY;
ALTER TABLE transfers FORCE ROW LEVEL SECURITY;
CREATE POLICY transfers_tenant_isolation ON transfers
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY transfers_migration_bypass ON transfers
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

CREATE INDEX IF NOT EXISTS team_refs_tenant_idx ON team_refs (tenant_id);
CREATE INDEX IF NOT EXISTS team_refs_scope_path_gist ON team_refs USING GIST (scope_path);
ALTER TABLE team_refs ENABLE ROW LEVEL SECURITY;
ALTER TABLE team_refs FORCE ROW LEVEL SECURITY;
CREATE POLICY team_refs_tenant_isolation ON team_refs
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY team_refs_migration_bypass ON team_refs
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

CREATE INDEX IF NOT EXISTS trial_sessions_tenant_idx ON trial_sessions (tenant_id);
CREATE INDEX IF NOT EXISTS trial_sessions_scope_path_gist ON trial_sessions USING GIST (scope_path);
ALTER TABLE trial_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE trial_sessions FORCE ROW LEVEL SECURITY;
CREATE POLICY trial_sessions_tenant_isolation ON trial_sessions
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY trial_sessions_migration_bypass ON trial_sessions
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

CREATE INDEX IF NOT EXISTS leads_tenant_idx ON leads (tenant_id);
CREATE INDEX IF NOT EXISTS leads_scope_path_gist ON leads USING GIST (scope_path);
ALTER TABLE leads ENABLE ROW LEVEL SECURITY;
ALTER TABLE leads FORCE ROW LEVEL SECURITY;
CREATE POLICY leads_tenant_isolation ON leads
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY leads_migration_bypass ON leads
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

CREATE INDEX IF NOT EXISTS lead_activities_tenant_idx ON lead_activities (tenant_id);
ALTER TABLE lead_activities ENABLE ROW LEVEL SECURITY;
ALTER TABLE lead_activities FORCE ROW LEVEL SECURITY;
CREATE POLICY lead_activities_tenant_isolation ON lead_activities
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY lead_activities_migration_bypass ON lead_activities
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
CREATE OR REPLACE FUNCTION lead_activities_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'lead_activities is append-only'; END $$;
CREATE TRIGGER lead_activities_no_update BEFORE UPDATE OR DELETE ON lead_activities FOR EACH ROW EXECUTE FUNCTION lead_activities_append_only();
CREATE TRIGGER lead_activities_no_truncate BEFORE TRUNCATE ON lead_activities FOR EACH STATEMENT EXECUTE FUNCTION lead_activities_append_only();

CREATE INDEX IF NOT EXISTS trial_bookings_tenant_idx ON trial_bookings (tenant_id);
ALTER TABLE trial_bookings ENABLE ROW LEVEL SECURITY;
ALTER TABLE trial_bookings FORCE ROW LEVEL SECURITY;
CREATE POLICY trial_bookings_tenant_isolation ON trial_bookings
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY trial_bookings_migration_bypass ON trial_bookings
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

CREATE INDEX IF NOT EXISTS registrations_tenant_idx ON registrations (tenant_id);
CREATE INDEX IF NOT EXISTS registrations_scope_path_gist ON registrations USING GIST (scope_path);
ALTER TABLE registrations ENABLE ROW LEVEL SECURITY;
ALTER TABLE registrations FORCE ROW LEVEL SECURITY;
CREATE POLICY registrations_tenant_isolation ON registrations
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY registrations_migration_bypass ON registrations
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

CREATE INDEX IF NOT EXISTS waitlist_entries_tenant_idx ON waitlist_entries (tenant_id);
CREATE INDEX IF NOT EXISTS waitlist_entries_scope_path_gist ON waitlist_entries USING GIST (scope_path);
ALTER TABLE waitlist_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE waitlist_entries FORCE ROW LEVEL SECURITY;
CREATE POLICY waitlist_entries_tenant_isolation ON waitlist_entries
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY waitlist_entries_migration_bypass ON waitlist_entries
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

CREATE INDEX IF NOT EXISTS offers_tenant_idx ON offers (tenant_id);
CREATE INDEX IF NOT EXISTS offers_scope_path_gist ON offers USING GIST (scope_path);
ALTER TABLE offers ENABLE ROW LEVEL SECURITY;
ALTER TABLE offers FORCE ROW LEVEL SECURITY;
CREATE POLICY offers_tenant_isolation ON offers
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY offers_migration_bypass ON offers
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

CREATE INDEX IF NOT EXISTS tenant_roots_tenant_idx ON tenant_roots (tenant_id);
ALTER TABLE tenant_roots ENABLE ROW LEVEL SECURITY;
ALTER TABLE tenant_roots FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_roots_tenant_isolation ON tenant_roots
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY tenant_roots_migration_bypass ON tenant_roots
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
