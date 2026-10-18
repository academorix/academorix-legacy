-- Row 15.16 / spec 058 E.6 (ADR 0020): the versioned price book and the session-unit ledger.
--
-- pricing/      payg_rates (offer heads), price_versions, credit_rules, policy_versions
-- entitlements/ entitlement_grants, entitlement_txns + entitlement_entries, booking_fundings
--
-- Units are a ledger, never a balance column: every balance is a SUM over entitlement_entries.
-- Versions, grants and the unit ledger are append-only by trigger; a versioned row may only be
-- archived once (archived_at NULL → set), never edited. Every table: RLS ENABLE + FORCE with the
-- tenant policy and the migration-bypass clause (template: @academorix/db tenantTableSql).
-- No table holds a name, a contact or a free-text personal field: athlete / payer ids only.

-- A versioned row is never edited; the one allowed change is setting archived_at once.
CREATE OR REPLACE FUNCTION commerce_version_archive_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND OLD.archived_at IS NULL AND NEW.archived_at IS NOT NULL
     AND to_jsonb(NEW) - 'archived_at' = to_jsonb(OLD) - 'archived_at' THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION '% is append-only (archive once, never edit)', TG_TABLE_NAME;
END $$;

-- ─── pricing ─────────────────────────────────────────────────────────────────────────────────

-- PAYG rate heads (plans and packs keep their heads in membership_plans / products). The selector
-- picks the most specific rate (coach > venue > programme > kind > default); null = any.
CREATE TABLE payg_rates (
  id          uuid PRIMARY KEY,                 -- prt_…
  tenant_id   uuid NOT NULL,
  name        text NOT NULL,
  kind        text NULL,                        -- session kind
  scope_path  ltree NULL,                       -- programme / team subtree
  resource_id uuid NULL,                        -- venue
  coach_id    uuid NULL,                        -- coach staff id
  active      boolean NOT NULL,                 -- false = archived: no new sales
  created_at  timestamptz NOT NULL,
  updated_at  timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS payg_rates_tenant_idx ON payg_rates (tenant_id);
ALTER TABLE payg_rates ENABLE ROW LEVEL SECURITY;
ALTER TABLE payg_rates FORCE ROW LEVEL SECURITY;
CREATE POLICY payg_rates_tenant_isolation ON payg_rates
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY payg_rates_migration_bypass ON payg_rates
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- The price of an offer (plan / pack / PAYG rate) over time. A price change is a new version;
-- effective_until is exclusive and fixed at publish (null = open-ended).
CREATE TABLE price_versions (
  id              uuid PRIMARY KEY,             -- prv_…
  tenant_id       uuid NOT NULL,
  offer_kind      text NOT NULL CHECK (offer_kind IN ('plan', 'pack', 'payg')),
  offer_id        uuid NOT NULL,                -- membership_plans / products / payg_rates id
  version         integer NOT NULL CHECK (version > 0),
  effective_from  date NOT NULL,
  effective_until date NULL CHECK (effective_until IS NULL OR effective_until > effective_from),
  price_minor     bigint NOT NULL CHECK (price_minor >= 0),
  currency        text NOT NULL,
  terms           jsonb NOT NULL DEFAULT '{}'::jsonb, -- plan: allowance / cycle terms; pack: credits, validity_days
  eligibility     jsonb NOT NULL DEFAULT '{}'::jsonb, -- @academorix/domain Eligibility
  created_by      uuid NULL,
  created_at      timestamptz NOT NULL,
  archived_at     timestamptz NULL,
  CONSTRAINT price_versions_version UNIQUE (tenant_id, offer_kind, offer_id, version)
);
CREATE INDEX price_versions_offer_idx ON price_versions (tenant_id, offer_kind, offer_id, effective_from);
CREATE INDEX IF NOT EXISTS price_versions_tenant_idx ON price_versions (tenant_id);
ALTER TABLE price_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE price_versions FORCE ROW LEVEL SECURITY;
CREATE POLICY price_versions_tenant_isolation ON price_versions
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY price_versions_migration_bypass ON price_versions
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
CREATE TRIGGER price_versions_append_only BEFORE UPDATE OR DELETE ON price_versions FOR EACH ROW EXECUTE FUNCTION commerce_version_archive_only();
CREATE TRIGGER price_versions_no_truncate BEFORE TRUNCATE ON price_versions FOR EACH STATEMENT EXECUTE FUNCTION commerce_version_archive_only();

-- Credit cost per session (default 1 when no rule matches), versioned per rule_id.
CREATE TABLE credit_rules (
  id              uuid PRIMARY KEY,             -- one version row
  tenant_id       uuid NOT NULL,
  rule_id         uuid NOT NULL,                -- crr_…: the logical rule its versions share
  version         integer NOT NULL CHECK (version > 0),
  effective_from  date NOT NULL,
  effective_until date NULL CHECK (effective_until IS NULL OR effective_until > effective_from),
  kind            text NULL,
  scope_path      ltree NULL,
  resource_id     uuid NULL,
  coach_id        uuid NULL,
  units           integer NOT NULL CHECK (units > 0),
  created_by      uuid NULL,
  created_at      timestamptz NOT NULL,
  archived_at     timestamptz NULL,
  CONSTRAINT credit_rules_version UNIQUE (tenant_id, rule_id, version)
);
CREATE INDEX IF NOT EXISTS credit_rules_tenant_idx ON credit_rules (tenant_id);
ALTER TABLE credit_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE credit_rules FORCE ROW LEVEL SECURITY;
CREATE POLICY credit_rules_tenant_isolation ON credit_rules
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY credit_rules_migration_bypass ON credit_rules
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
CREATE TRIGGER credit_rules_append_only BEFORE UPDATE OR DELETE ON credit_rules FOR EACH ROW EXECUTE FUNCTION commerce_version_archive_only();
CREATE TRIGGER credit_rules_no_truncate BEFORE TRUNCATE ON credit_rules FOR EACH STATEMENT EXECUTE FUNCTION commerce_version_archive_only();

-- Booking-policy versions per scope (the tenant root path = academy-wide). A booking locks the
-- version it was quoted under; `terms` is @academorix/domain BookingPolicy.
CREATE TABLE policy_versions (
  id              uuid PRIMARY KEY,             -- plv_…
  tenant_id       uuid NOT NULL,
  scope_path      ltree NOT NULL,
  version         integer NOT NULL CHECK (version > 0),
  effective_from  date NOT NULL,
  effective_until date NULL CHECK (effective_until IS NULL OR effective_until > effective_from),
  terms           jsonb NOT NULL,
  created_by      uuid NULL,
  created_at      timestamptz NOT NULL,
  archived_at     timestamptz NULL,
  CONSTRAINT policy_versions_version UNIQUE (tenant_id, scope_path, version)
);
CREATE INDEX policy_versions_scope_idx ON policy_versions USING gist (scope_path);
CREATE INDEX IF NOT EXISTS policy_versions_tenant_idx ON policy_versions (tenant_id);
ALTER TABLE policy_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE policy_versions FORCE ROW LEVEL SECURITY;
CREATE POLICY policy_versions_tenant_isolation ON policy_versions
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY policy_versions_migration_bypass ON policy_versions
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
CREATE TRIGGER policy_versions_append_only BEFORE UPDATE OR DELETE ON policy_versions FOR EACH ROW EXECUTE FUNCTION commerce_version_archive_only();
CREATE TRIGGER policy_versions_no_truncate BEFORE TRUNCATE ON policy_versions FOR EACH STATEMENT EXECUTE FUNCTION commerce_version_archive_only();

-- ─── entitlements (the unit ledger) ──────────────────────────────────────────────────────────

-- One lot of units for one athlete. Units live in the entries; `units` is the issued amount.
CREATE TABLE entitlement_grants (
  id               uuid PRIMARY KEY,            -- egr_…
  tenant_id        uuid NOT NULL,
  grant_key        text NOT NULL,               -- pack:<invoice>:<line>, allowance:<membership>:<cycle>, …
  athlete_id       uuid NOT NULL,
  payer_user_id    uuid NOT NULL,
  source           text NOT NULL CHECK (source IN ('allowance', 'pack', 'make_up', 'carryover', 'trial', 'adjustment', 'exception')),
  membership_id    uuid NULL,
  invoice_id       uuid NULL,
  price_version_id uuid NULL REFERENCES price_versions (id),
  units            integer NOT NULL CHECK (units > 0),
  valid_from       date NOT NULL,
  expires_on       date NULL CHECK (expires_on IS NULL OR expires_on >= valid_from),
  cycle_start      date NULL,
  cycle_end        date NULL,
  eligibility      jsonb NOT NULL DEFAULT '{}'::jsonb, -- snapshot at grant time
  reason           text NULL,                   -- required for staff-made grants
  granted_by       uuid NULL,                   -- null = system
  granted_at       timestamptz NOT NULL,
  CONSTRAINT entitlement_grants_key UNIQUE (tenant_id, grant_key),
  CONSTRAINT entitlement_grants_reason CHECK (source NOT IN ('adjustment', 'exception') OR (reason IS NOT NULL AND granted_by IS NOT NULL))
);
CREATE INDEX entitlement_grants_athlete_idx ON entitlement_grants (tenant_id, athlete_id, expires_on);
CREATE INDEX entitlement_grants_membership_idx ON entitlement_grants (tenant_id, membership_id) WHERE membership_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS entitlement_grants_tenant_idx ON entitlement_grants (tenant_id);
ALTER TABLE entitlement_grants ENABLE ROW LEVEL SECURITY;
ALTER TABLE entitlement_grants FORCE ROW LEVEL SECURITY;
CREATE POLICY entitlement_grants_tenant_isolation ON entitlement_grants
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY entitlement_grants_migration_bypass ON entitlement_grants
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
CREATE OR REPLACE FUNCTION entitlement_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION '% is append-only', TG_TABLE_NAME; END $$;
CREATE TRIGGER entitlement_grants_no_update BEFORE UPDATE OR DELETE ON entitlement_grants FOR EACH ROW EXECUTE FUNCTION entitlement_append_only();
CREATE TRIGGER entitlement_grants_no_truncate BEFORE TRUNCATE ON entitlement_grants FOR EACH STATEMENT EXECUTE FUNCTION entitlement_append_only();

-- One unit movement. `key` makes a replay post once (reserve:<booking>, consume:<attendanceEvent>, …).
CREATE TABLE entitlement_txns (
  id                  uuid PRIMARY KEY,         -- etx_…
  tenant_id           uuid NOT NULL,
  kind                text NOT NULL CHECK (kind IN ('grant', 'reserve', 'release', 'consume', 'consume_direct', 'forfeit', 'expire', 'reverse', 'adjust', 'exception')),
  key                 text NOT NULL,
  athlete_id          uuid NOT NULL,
  booking_id          uuid NULL,
  attendance_event_id text NULL,
  reverses_txn_id     uuid NULL REFERENCES entitlement_txns (id),
  reason              text NULL,
  actor_user_id       uuid NULL,                -- null = system
  at                  timestamptz NOT NULL,
  CONSTRAINT entitlement_txns_key UNIQUE (tenant_id, key),
  CONSTRAINT entitlement_txns_reason CHECK (kind NOT IN ('adjust', 'exception') OR (reason IS NOT NULL AND actor_user_id IS NOT NULL))
);
CREATE INDEX entitlement_txns_athlete_idx ON entitlement_txns (tenant_id, athlete_id, at);
CREATE INDEX entitlement_txns_booking_idx ON entitlement_txns (tenant_id, booking_id) WHERE booking_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS entitlement_txns_tenant_idx ON entitlement_txns (tenant_id);
ALTER TABLE entitlement_txns ENABLE ROW LEVEL SECURITY;
ALTER TABLE entitlement_txns FORCE ROW LEVEL SECURITY;
CREATE POLICY entitlement_txns_tenant_isolation ON entitlement_txns
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY entitlement_txns_migration_bypass ON entitlement_txns
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
CREATE TRIGGER entitlement_txns_no_update BEFORE UPDATE OR DELETE ON entitlement_txns FOR EACH ROW EXECUTE FUNCTION entitlement_append_only();
CREATE TRIGGER entitlement_txns_no_truncate BEFORE TRUNCATE ON entitlement_txns FOR EACH STATEMENT EXECUTE FUNCTION entitlement_append_only();

CREATE TABLE entitlement_entries (
  id        bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tenant_id uuid NOT NULL,
  txn_id    uuid NOT NULL REFERENCES entitlement_txns (id),
  grant_id  uuid NOT NULL REFERENCES entitlement_grants (id),
  bucket    text NOT NULL CHECK (bucket IN ('issued', 'available', 'reserved', 'consumed', 'forfeited', 'expired')),
  units     integer NOT NULL CHECK (units <> 0)
);
CREATE INDEX entitlement_entries_txn_idx ON entitlement_entries (txn_id);
CREATE INDEX entitlement_entries_grant_idx ON entitlement_entries (tenant_id, grant_id, bucket);
CREATE INDEX IF NOT EXISTS entitlement_entries_tenant_idx ON entitlement_entries (tenant_id);
ALTER TABLE entitlement_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE entitlement_entries FORCE ROW LEVEL SECURITY;
CREATE POLICY entitlement_entries_tenant_isolation ON entitlement_entries
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY entitlement_entries_migration_bypass ON entitlement_entries
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
CREATE TRIGGER entitlement_entries_no_update BEFORE UPDATE OR DELETE ON entitlement_entries FOR EACH ROW EXECUTE FUNCTION entitlement_append_only();
CREATE TRIGGER entitlement_entries_no_truncate BEFORE TRUNCATE ON entitlement_entries FOR EACH STATEMENT EXECUTE FUNCTION entitlement_append_only();

-- Checked at COMMIT (deferred), like ledger_entries: a txn has ≥ 2 entries summing to zero, and
-- no grant's available / reserved / consumed / forfeited / expired bucket goes below zero
-- (the only way past an empty lot is an `exception` grant, never a negative balance).
CREATE OR REPLACE FUNCTION entitlement_assert_valid() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE s bigint; n int; neg text;
BEGIN
  SELECT COALESCE(SUM(units), 0), COUNT(*) INTO s, n FROM entitlement_entries WHERE txn_id = NEW.txn_id;
  IF n < 2 THEN RAISE EXCEPTION 'entitlement txn % needs at least two entries', NEW.txn_id; END IF;
  IF s <> 0 THEN RAISE EXCEPTION 'entitlement txn % is unbalanced (off by %)', NEW.txn_id, s; END IF;
  SELECT bucket INTO neg FROM entitlement_entries
    WHERE grant_id = NEW.grant_id AND bucket <> 'issued'
    GROUP BY bucket HAVING SUM(units) < 0 LIMIT 1;
  IF neg IS NOT NULL THEN RAISE EXCEPTION 'entitlement grant % would go negative in %', NEW.grant_id, neg; END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER entitlement_entries_valid AFTER INSERT ON entitlement_entries
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION entitlement_assert_valid();

-- How one booking is funded, with the quoted terms locked (price / policy version, unit cost,
-- amount, cancellation deadline). Status moves held → reserved → consumed / released / forfeited;
-- a held row past hold_expires_at is released by the sweeper.
CREATE TABLE booking_fundings (
  id                uuid PRIMARY KEY,           -- bfd_…
  tenant_id         uuid NOT NULL,
  booking_id        uuid NOT NULL,              -- scheduling's session_bookings id
  session_id        uuid NOT NULL,
  athlete_id        uuid NOT NULL,
  payer_user_id     uuid NOT NULL,
  status            text NOT NULL CHECK (status IN ('held', 'reserved', 'consumed', 'released', 'forfeited', 'expired')),
  source            text NOT NULL CHECK (source IN ('allowance', 'pack', 'make_up', 'carryover', 'trial', 'adjustment', 'exception', 'payg')),
  draws             jsonb NOT NULL DEFAULT '[]'::jsonb, -- [{ grantId, units }]; empty for PAYG
  units             integer NOT NULL CHECK (units >= 0),
  amount_minor      bigint NULL CHECK (amount_minor IS NULL OR amount_minor >= 0), -- PAYG only
  currency          text NULL,
  payg_rate_id      uuid NULL REFERENCES payg_rates (id),
  price_version_id  uuid NULL REFERENCES price_versions (id),
  policy_version_id uuid NOT NULL REFERENCES policy_versions (id),
  invoice_id        uuid NULL,
  cancel_deadline   timestamptz NOT NULL,
  hold_expires_at   timestamptz NULL,
  parent_override   boolean NOT NULL DEFAULT false,
  created_at        timestamptz NOT NULL,
  updated_at        timestamptz NOT NULL,
  CONSTRAINT booking_fundings_booking UNIQUE (tenant_id, booking_id),
  CONSTRAINT booking_fundings_payg CHECK ((source = 'payg') = (amount_minor IS NOT NULL AND currency IS NOT NULL)),
  CONSTRAINT booking_fundings_hold CHECK (status <> 'held' OR hold_expires_at IS NOT NULL)
);
CREATE INDEX booking_fundings_athlete_idx ON booking_fundings (tenant_id, athlete_id, status);
CREATE INDEX booking_fundings_hold_idx ON booking_fundings (hold_expires_at) WHERE status = 'held';
CREATE INDEX IF NOT EXISTS booking_fundings_tenant_idx ON booking_fundings (tenant_id);
ALTER TABLE booking_fundings ENABLE ROW LEVEL SECURITY;
ALTER TABLE booking_fundings FORCE ROW LEVEL SECURITY;
CREATE POLICY booking_fundings_tenant_isolation ON booking_fundings
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY booking_fundings_migration_bypass ON booking_fundings
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
