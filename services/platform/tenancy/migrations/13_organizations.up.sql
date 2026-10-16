-- Organizations and academies, Stripe-style (BL 2.12; LAUNCH-PLAN "Organizations and academies").
--
-- 1. account_members (12) gains the reach of an organization role and its bookkeeping:
--      academy_ids  the academies (public ten_… ids) an admin / viewer reaches; NULL = every
--                   academy of the organization, including ones created later. Always NULL for
--                   an owner (owners reach everything; enforced by the CHECK below).
--      added_by     the user (usr_…) who added the member; NULL for the founder and the backfill.
--      updated_at   last role / reach change.
--    The role is checked here too (owner | admin | viewer, @academorix/domain ORG_ROLES).
--    Still a global registry (no tenant_id, no RLS): it spans academies by design; every read is
--    filtered on the caller's own user id or on an organization the caller belongs to (code).
--
-- 2. academy_rollups — the organization home's read model: one row per academy with the
--    headline figures (active athletes, overdue invoices + amount, collected in 30 days, recent
--    safeguarding concerns). Tenant-owned (RLS ENABLE + FORCE): the home reads each academy under
--    its own app.tenant_id — there is NO cross-tenant policy. Events (invoice-changed,
--    athlete-registered, enrollment-changed, safety-alert) mark a row dirty; a cron refreshes
--    dirty / old rows from reports' read models. Counts and integer minor units only.
--
-- 3. rollup_concerns — safety's `concern_raised` alerts, ids and time only (no child, no case
--    detail), so the roll-up can count concerns of the last 30 days without ever reading the
--    restricted safeguarding table. Tenant-owned, RLS ENABLE + FORCE.

ALTER TABLE account_members ADD COLUMN academy_ids text[] NULL;
ALTER TABLE account_members ADD COLUMN added_by text NULL;
ALTER TABLE account_members ADD COLUMN updated_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE account_members ALTER COLUMN updated_at DROP DEFAULT;
ALTER TABLE account_members ADD CONSTRAINT account_members_role_check
  CHECK (role IN ('owner', 'admin', 'viewer'));
ALTER TABLE account_members ADD CONSTRAINT account_members_owner_reach_check
  CHECK (role <> 'owner' OR academy_ids IS NULL);

CREATE TABLE academy_rollups (
  tenant_id                 uuid PRIMARY KEY,      -- the academy (ten_…)
  currency                  text NOT NULL,         -- the academy's reporting currency (ISO 4217)
  active_athletes           int NOT NULL DEFAULT 0,
  overdue_invoices          int NOT NULL DEFAULT 0,
  overdue_minor             bigint NOT NULL DEFAULT 0,   -- integer minor units of `currency`
  collected_30d_minor       bigint NOT NULL DEFAULT 0,   -- integer minor units of `currency`
  safeguarding_concerns_30d int NOT NULL DEFAULT 0,      -- a count only
  dirty                     boolean NOT NULL DEFAULT true,  -- an event arrived since the refresh
  refreshed_at              timestamptz NULL,      -- NULL = never computed
  updated_at                timestamptz NOT NULL
);
-- The refresh cron finds rows to recompute.
CREATE INDEX academy_rollups_stale_idx ON academy_rollups (refreshed_at) WHERE dirty;
ALTER TABLE academy_rollups ENABLE ROW LEVEL SECURITY;
ALTER TABLE academy_rollups FORCE ROW LEVEL SECURITY;
CREATE POLICY academy_rollups_tenant_isolation ON academy_rollups
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY academy_rollups_migration_bypass ON academy_rollups
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

CREATE TABLE rollup_concerns (
  tenant_id   uuid NOT NULL,                       -- the academy (ten_…)
  alert_key   text NOT NULL,                       -- the safety-alert dedupe key (redelivery-safe)
  occurred_at timestamptz NOT NULL,                -- when the concern was raised
  PRIMARY KEY (tenant_id, alert_key)
);
-- The 30-day count.
CREATE INDEX rollup_concerns_time_idx ON rollup_concerns (tenant_id, occurred_at);
ALTER TABLE rollup_concerns ENABLE ROW LEVEL SECURITY;
ALTER TABLE rollup_concerns FORCE ROW LEVEL SECURITY;
CREATE POLICY rollup_concerns_tenant_isolation ON rollup_concerns
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY rollup_concerns_migration_bypass ON rollup_concerns
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- 4. Moving an academy to another organization (POST /organizations/:id/academies/move): its own
--    business entities (business_entities.tenant_id = the academy) move with it. The account
--    policy (1_tenancy) can't see them once tenants.account_id has changed, so this second,
--    narrow permissive policy admits an academy to the entities IT created (an UPDATE with a
--    WHERE must pass a SELECT policy too, hence not FOR UPDATE only), and every write must leave
--    them in its own (current) organization. Nothing of another academy or organization becomes
--    visible: the set is a subset of what the academy created.
CREATE POLICY business_entities_own_academy ON business_entities
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
              AND account_id = (SELECT t.account_id FROM tenants t
                                WHERE t.id = NULLIF(current_setting('app.tenant_id', true), '')::uuid));
