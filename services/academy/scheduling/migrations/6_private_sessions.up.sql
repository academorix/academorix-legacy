-- scheduling: private sessions (Schedule › Private sessions) — 1:1 and small-group (≤ 4)
-- bookings with a coach inside his weekly availability. Money is commerce's: a priced booking
-- asks commerce to place one order per paying family (`orders` keeps only the external refs and
-- the share); nothing here charges.
-- Tenant isolation: both tables are tenant-owned (RLS ENABLE + FORCE, policy on
-- app.tenant_id; template: @academorix/db tenantTableSql). Bookings belong to the coach's branch
-- node (scope_id + scope_path) so staff read them through withScope.

CREATE TABLE private_coach_profiles (
  staff_id           uuid PRIMARY KEY,                -- stf_…
  tenant_id          uuid NOT NULL,
  availability       jsonb NOT NULL DEFAULT '[]',     -- [{ weekday 1–7, from "HH:MM", to "HH:MM" }]
  hourly_rate_minor  bigint NOT NULL,                 -- 60-minute 1:1, integer minor units
  currency           text NOT NULL,
  updated_by         uuid NULL,                       -- usr_…
  updated_at         timestamptz NOT NULL
);

CREATE TABLE private_bookings (
  id                 uuid PRIMARY KEY,                -- pvb_…
  tenant_id          uuid NOT NULL,
  scope_id           uuid NOT NULL,                   -- the coach's branch node
  scope_path         ltree NOT NULL,
  staff_id           uuid NOT NULL,                   -- stf_…
  athlete_ids        text[] NOT NULL DEFAULT '{}',    -- ath_… (1–4)
  starts_at          timestamptz NOT NULL,
  ends_at            timestamptz NOT NULL,
  venue              text NOT NULL,
  status             text NOT NULL,                   -- booked | cancelled
  price_minor        bigint NULL,                     -- null = free
  currency           text NULL,
  orders             jsonb NOT NULL DEFAULT '[]',     -- [{ externalRef, athleteId, payerUserId, amountMinor }]
  note               text NULL,
  cancel_reason      text NULL,
  idempotency_key    text NOT NULL,                   -- the create's key: a retried create resumes
  created_by         uuid NOT NULL,                   -- usr_…
  created_at         timestamptz NOT NULL,
  updated_at         timestamptz NOT NULL
);
CREATE UNIQUE INDEX private_bookings_key_idx ON private_bookings (tenant_id, idempotency_key);
CREATE INDEX private_bookings_staff_idx ON private_bookings (staff_id, starts_at);

-- private_coach_profiles: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS private_coach_profiles_tenant_idx ON private_coach_profiles (tenant_id);
ALTER TABLE private_coach_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE private_coach_profiles FORCE ROW LEVEL SECURITY;
CREATE POLICY private_coach_profiles_tenant_isolation ON private_coach_profiles
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY private_coach_profiles_migration_bypass ON private_coach_profiles
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- private_bookings: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS private_bookings_tenant_idx ON private_bookings (tenant_id);
CREATE INDEX IF NOT EXISTS private_bookings_scope_path_gist ON private_bookings USING GIST (scope_path);
ALTER TABLE private_bookings ENABLE ROW LEVEL SECURITY;
ALTER TABLE private_bookings FORCE ROW LEVEL SECURITY;
CREATE POLICY private_bookings_tenant_isolation ON private_bookings
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY private_bookings_migration_bypass ON private_bookings
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
