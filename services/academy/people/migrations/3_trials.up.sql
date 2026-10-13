-- Teams › Trials (DEVELOP, 2026-10-03). Additive only.
--
-- A trial session per team (scoped to the team node) and the children invited to it:
-- invite → attended / no-show → offer / waitlist / decline → convert (a registration request).

CREATE TABLE trial_slots (
  id                 uuid PRIMARY KEY,           -- public id tsl_…
  tenant_id          uuid NOT NULL,
  scope_id           uuid NOT NULL,              -- the team node
  scope_path         ltree NOT NULL,
  team_id            uuid NOT NULL,
  venue              text NOT NULL,
  starts_at          timestamptz NOT NULL,
  ends_at            timestamptz NOT NULL,
  capacity           integer NOT NULL,
  created_by_user_id uuid NULL,
  created_at         timestamptz NOT NULL
);
CREATE INDEX trial_slots_team_idx ON trial_slots (tenant_id, team_id, starts_at);

CREATE TABLE trial_candidates (
  id              uuid PRIMARY KEY,              -- public id tcd_…
  tenant_id       uuid NOT NULL,
  scope_id        uuid NOT NULL,                 -- the slot's team node (denormalised)
  scope_path      ltree NOT NULL,
  slot_id         uuid NOT NULL,
  team_id         uuid NOT NULL,
  child           jsonb NOT NULL,                -- PII (a child): name, date of birth, gender
  guardian        jsonb NOT NULL,                -- PII: name, email, phone
  source          text NULL,
  status          text NOT NULL,                 -- invited | attended | no_show | cancelled
  decision        text NULL,                     -- offer | waitlist | decline
  note            text NULL,
  registration_id uuid NULL,
  invited_at      timestamptz NOT NULL,
  updated_at      timestamptz NOT NULL
);
CREATE INDEX trial_candidates_slot_idx ON trial_candidates (tenant_id, slot_id);

CREATE INDEX IF NOT EXISTS trial_slots_tenant_idx ON trial_slots (tenant_id);
CREATE INDEX IF NOT EXISTS trial_slots_scope_path_gist ON trial_slots USING GIST (scope_path);
ALTER TABLE trial_slots ENABLE ROW LEVEL SECURITY;
ALTER TABLE trial_slots FORCE ROW LEVEL SECURITY;
CREATE POLICY trial_slots_tenant_isolation ON trial_slots
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY trial_slots_migration_bypass ON trial_slots
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

CREATE INDEX IF NOT EXISTS trial_candidates_tenant_idx ON trial_candidates (tenant_id);
CREATE INDEX IF NOT EXISTS trial_candidates_scope_path_gist ON trial_candidates USING GIST (scope_path);
ALTER TABLE trial_candidates ENABLE ROW LEVEL SECURITY;
ALTER TABLE trial_candidates FORCE ROW LEVEL SECURITY;
CREATE POLICY trial_candidates_tenant_isolation ON trial_candidates
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY trial_candidates_migration_bypass ON trial_candidates
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
