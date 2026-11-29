-- Spec 058 Phase 1b (row 15.17): extra sessions + parent authorizations (E.16) and deferred revenue
-- lots (E.17). Ids, amounts and codes only — no names, no free text beyond a staff decision reason.
--
-- Tenant isolation: all four tables are tenant-owned (RLS ENABLE + FORCE, policy on
-- app.tenant_id; template: @academorix/db tenantTableSql) and have an isolation test in
-- extras.test.ts.

-- E.16: what a payer agreed to. Append-only except `revoked_*` (revoking never rewrites history:
-- a charge made before the revoke stays authorized by it).
CREATE TABLE extra_authorizations (
  id              uuid PRIMARY KEY,                 -- exa_…
  tenant_id       uuid NOT NULL,
  payer_user_id   uuid NOT NULL,                    -- usr_…
  athlete_id      uuid NOT NULL,                    -- ath_…
  scope           text NOT NULL CHECK (scope IN ('session', 'standing')),
  event_id        uuid NULL,                        -- evt_…, for scope = session
  max_per_month   integer NULL CHECK (max_per_month IS NULL OR max_per_month > 0),
  cap_minor       bigint NULL CHECK (cap_minor IS NULL OR cap_minor > 0),
  consent_version text NOT NULL,                    -- the consent text version the payer accepted
  channel         text NOT NULL CHECK (channel IN ('app', 'desk', 'web')),
  authorized_by   uuid NOT NULL,                    -- usr_… (the payer, or the desk staff for them)
  authorized_at   timestamptz NOT NULL,
  revoked_by      uuid NULL,
  revoked_at      timestamptz NULL,
  CONSTRAINT extra_authorizations_scope CHECK (
    (scope = 'session' AND event_id IS NOT NULL AND max_per_month IS NULL AND cap_minor IS NULL)
    OR (scope = 'standing' AND event_id IS NULL))
);
CREATE INDEX extra_authorizations_athlete_idx ON extra_authorizations (tenant_id, athlete_id, payer_user_id);
CREATE INDEX IF NOT EXISTS extra_authorizations_tenant_idx ON extra_authorizations (tenant_id);
ALTER TABLE extra_authorizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE extra_authorizations FORCE ROW LEVEL SECURITY;
CREATE POLICY extra_authorizations_tenant_isolation ON extra_authorizations
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY extra_authorizations_migration_bypass ON extra_authorizations
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- E.16: one row per athlete per session attended with nothing to pay for it. `extra_key` is
-- `extra:<athlete>:<event>` (entitlementKeys.extra) — the unique key behind "at most one charge".
CREATE TABLE extra_sessions (
  id                  uuid PRIMARY KEY,             -- exs_…
  tenant_id           uuid NOT NULL,
  extra_key           text NOT NULL,
  athlete_id          uuid NOT NULL,
  session_id          uuid NOT NULL,                -- evt_…
  attendance_event_id text NOT NULL,                -- the mark that made it an extra
  attended_on         date NOT NULL,
  payer_user_id       uuid NULL,                    -- null = nobody known to bill (flag no_payer)
  status              text NOT NULL CHECK (status IN ('pending_authorization', 'pending_review', 'invoiced', 'charged', 'waived', 'blocked', 'voided')),
  flag                text NULL CHECK (flag IS NULL OR flag IN ('policy_breach', 'no_payer', 'no_price', 'corrected')),
  mode                text NOT NULL CHECK (mode IN ('preauthorized', 'review', 'strict')),  -- extras.mode when it arose
  authorization_id    uuid NULL REFERENCES extra_authorizations (id),
  amount_minor        bigint NULL CHECK (amount_minor IS NULL OR amount_minor >= 0),  -- before VAT
  currency            text NULL,
  order_id            uuid NULL,                    -- the invoiced order (externalRef = extra_key)
  invoice_id          uuid NULL,
  decided_by          uuid NULL,                    -- usr_…
  decided_at          timestamptz NULL,
  decision_reason     text NULL,                    -- staff text, audit-mirrored; never shown to the family
  created_at          timestamptz NOT NULL,
  updated_at          timestamptz NOT NULL,
  CONSTRAINT extra_sessions_key UNIQUE (tenant_id, extra_key),
  CONSTRAINT extra_sessions_decided CHECK (decided_at IS NULL OR decided_by IS NOT NULL)
);
CREATE INDEX extra_sessions_status_idx ON extra_sessions (tenant_id, status, created_at);
CREATE INDEX extra_sessions_athlete_idx ON extra_sessions (tenant_id, athlete_id, attended_on);
CREATE INDEX IF NOT EXISTS extra_sessions_tenant_idx ON extra_sessions (tenant_id);
ALTER TABLE extra_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE extra_sessions FORCE ROW LEVEL SECURITY;
CREATE POLICY extra_sessions_tenant_isolation ON extra_sessions
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY extra_sessions_migration_bypass ON extra_sessions
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- E.17: the money side of a paid lot. One row per pack lot at the sale: its net price moved from
-- revenue to deferred_revenue. What has been recognised or broken since is a SUM over the
-- postings below — never a stored balance.
CREATE TABLE deferred_revenue_lots (
  grant_id       uuid PRIMARY KEY,                  -- egr_… (entitlement_grants.id)
  tenant_id      uuid NOT NULL,
  currency       text NOT NULL,
  total_units    integer NOT NULL CHECK (total_units > 0),
  deferred_minor bigint NOT NULL CHECK (deferred_minor > 0),  -- net of VAT
  invoice_id     uuid NULL,
  created_at     timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS deferred_revenue_lots_tenant_idx ON deferred_revenue_lots (tenant_id);
ALTER TABLE deferred_revenue_lots ENABLE ROW LEVEL SECURITY;
ALTER TABLE deferred_revenue_lots FORCE ROW LEVEL SECURITY;
CREATE POLICY deferred_revenue_lots_tenant_isolation ON deferred_revenue_lots
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY deferred_revenue_lots_migration_bypass ON deferred_revenue_lots
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- E.17: one signed movement of a lot's deferred amount. `kind` mirrors the ledger transaction it
-- posted (revenue_recognised +, revenue_reversed −, deferred_breakage +); `key` is unique per
-- tenant, so a replay posts once. Append-only.
CREATE TABLE deferred_revenue_postings (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tenant_id    uuid NOT NULL,
  grant_id     uuid NOT NULL REFERENCES deferred_revenue_lots (grant_id),
  key          text NOT NULL,
  kind         text NOT NULL CHECK (kind IN ('revenue_recognised', 'revenue_reversed', 'deferred_breakage')),
  units        integer NOT NULL CHECK (units <> 0),         -- signed like amount_minor
  amount_minor bigint NOT NULL CHECK (amount_minor <> 0),
  at           timestamptz NOT NULL,
  CONSTRAINT deferred_revenue_postings_key UNIQUE (tenant_id, key)
);
CREATE INDEX deferred_revenue_postings_grant_idx ON deferred_revenue_postings (tenant_id, grant_id);
CREATE INDEX IF NOT EXISTS deferred_revenue_postings_tenant_idx ON deferred_revenue_postings (tenant_id);
ALTER TABLE deferred_revenue_postings ENABLE ROW LEVEL SECURITY;
ALTER TABLE deferred_revenue_postings FORCE ROW LEVEL SECURITY;
CREATE POLICY deferred_revenue_postings_tenant_isolation ON deferred_revenue_postings
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY deferred_revenue_postings_migration_bypass ON deferred_revenue_postings
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
CREATE TRIGGER deferred_revenue_lots_no_update BEFORE UPDATE OR DELETE ON deferred_revenue_lots FOR EACH ROW EXECUTE FUNCTION entitlement_append_only();
CREATE TRIGGER deferred_revenue_postings_no_update BEFORE UPDATE OR DELETE ON deferred_revenue_postings FOR EACH ROW EXECUTE FUNCTION entitlement_append_only();
