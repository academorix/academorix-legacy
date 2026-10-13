-- medical: the medical card (allergies, conditions, medication, emergency contacts), the
-- profile extension (immunisations, emergency plan), clinical notes, clearances and injuries.
-- Special-category data in its OWN database: nothing else joins to it; other services get
-- status words and an alert flag through events / internal endpoints only.
-- Tenant isolation: RLS ENABLE + FORCE, policy on app.tenant_id (template: @academorix/db
-- tenantTableSql). `clinical_notes` adds a RESTRICTIVE policy: rows are visible only inside a
-- transaction that set `app.medical_clinical = 'on'` after the medical-staff permission check.

CREATE TABLE cards (
  athlete_id          uuid PRIMARY KEY,              -- ath_…
  tenant_id           uuid NOT NULL,
  allergies           jsonb NOT NULL DEFAULT '[]',   -- special: [{ name, severity, action }]
  conditions          jsonb NOT NULL DEFAULT '[]',   -- special: [{ name, notes }]
  medications         jsonb NOT NULL DEFAULT '[]',   -- special: [text]
  emergency_contacts  jsonb NOT NULL DEFAULT '[]',   -- PII: [{ name, relationship, phone }]
  blood_type          text NULL,                     -- special
  updated_at          timestamptz NOT NULL,
  updated_by          uuid NOT NULL
);
CREATE INDEX IF NOT EXISTS cards_tenant_idx ON cards (tenant_id);
ALTER TABLE cards ENABLE ROW LEVEL SECURITY;
ALTER TABLE cards FORCE ROW LEVEL SECURITY;
CREATE POLICY cards_tenant_isolation ON cards
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY cards_migration_bypass ON cards
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

CREATE TABLE profiles (
  athlete_id      uuid PRIMARY KEY,
  tenant_id       uuid NOT NULL,
  immunisations   jsonb NOT NULL DEFAULT '[]',       -- special
  emergency_plan  jsonb NULL,                        -- special: { summary, steps, hospital }
  updated_at      timestamptz NOT NULL,
  updated_by      uuid NOT NULL
);
CREATE INDEX IF NOT EXISTS profiles_tenant_idx ON profiles (tenant_id);
ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE profiles FORCE ROW LEVEL SECURITY;
CREATE POLICY profiles_tenant_isolation ON profiles
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY profiles_migration_bypass ON profiles
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

CREATE TABLE clinical_notes (
  athlete_id  uuid PRIMARY KEY,
  tenant_id   uuid NOT NULL,
  notes       text NOT NULL,                         -- special: medical staff only
  updated_at  timestamptz NOT NULL,
  updated_by  uuid NOT NULL
);
CREATE INDEX IF NOT EXISTS clinical_notes_tenant_idx ON clinical_notes (tenant_id);
ALTER TABLE clinical_notes ENABLE ROW LEVEL SECURITY;
ALTER TABLE clinical_notes FORCE ROW LEVEL SECURITY;
CREATE POLICY clinical_notes_tenant_isolation ON clinical_notes
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY clinical_notes_migration_bypass ON clinical_notes
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
CREATE POLICY clinical_notes_medical_only ON clinical_notes AS RESTRICTIVE
  USING (current_setting('app.medical_clinical', true) = 'on')
  WITH CHECK (current_setting('app.medical_clinical', true) = 'on');

CREATE TABLE injuries (
  id           uuid PRIMARY KEY,                     -- inj_…
  tenant_id    uuid NOT NULL,
  athlete_id   uuid NOT NULL,
  label        text NOT NULL,                        -- coach-safe ("Ankle"); detail stays in clinical notes
  occurred_on  text NOT NULL,
  incident_id  text NULL,                            -- safety's inc_…, when there was one
  status       text NOT NULL,                        -- open | resolved
  resolved_by  uuid NULL,                            -- the RTP clearance
  resolved_on  text NULL,
  recorded_by  uuid NOT NULL,
  recorded_at  timestamptz NOT NULL
);
CREATE INDEX injuries_athlete_idx ON injuries (athlete_id);
CREATE INDEX IF NOT EXISTS injuries_tenant_idx ON injuries (tenant_id);
ALTER TABLE injuries ENABLE ROW LEVEL SECURITY;
ALTER TABLE injuries FORCE ROW LEVEL SECURITY;
CREATE POLICY injuries_tenant_isolation ON injuries
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY injuries_migration_bypass ON injuries
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

CREATE TABLE clearances (
  id              uuid PRIMARY KEY,                  -- mcl_…
  tenant_id       uuid NOT NULL,
  athlete_id      uuid NOT NULL,
  kind            text NOT NULL,                     -- pre_participation | return_to_play
  outcome         text NOT NULL,                     -- cleared | cleared_with_restrictions | not_cleared
  restrictions    text NULL,                         -- coach-safe words, never a diagnosis
  issued_on       text NOT NULL,
  expires_on      text NULL,
  issued_by       uuid NOT NULL,
  issued_by_name  text NOT NULL,
  reference       text NULL,                         -- the clinic letter no.
  injury_id       uuid NULL,
  recorded_at     timestamptz NOT NULL
);
CREATE INDEX clearances_athlete_idx ON clearances (athlete_id);
CREATE INDEX IF NOT EXISTS clearances_tenant_idx ON clearances (tenant_id);
ALTER TABLE clearances ENABLE ROW LEVEL SECURITY;
ALTER TABLE clearances FORCE ROW LEVEL SECURITY;
CREATE POLICY clearances_tenant_isolation ON clearances
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY clearances_migration_bypass ON clearances
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
CREATE OR REPLACE FUNCTION clearances_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'clearances is append-only'; END $$;
CREATE TRIGGER clearances_no_update BEFORE UPDATE OR DELETE ON clearances FOR EACH ROW EXECUTE FUNCTION clearances_append_only();
CREATE TRIGGER clearances_no_truncate BEFORE TRUNCATE ON clearances FOR EACH STATEMENT EXECUTE FUNCTION clearances_append_only();
