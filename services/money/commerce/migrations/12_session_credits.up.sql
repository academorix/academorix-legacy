-- Session credits (REMAINING-TASKS 2.32): sessions a family prepaid (a session pack) or staff
-- granted, debited one per attended session and lapsing on a date. Units, not money — the
-- ledger is untouched. Nothing stores a balance: a lot's remaining units are the SUM of its
-- entries (grant +n, debit −1, reversal +1, expiry / void −remaining), like the wallet's lots.
--
--   products.validity_days        a session pack is valid this many days from purchase (NULL =
--                                 the default of 90)
--   session_credit_lots           one lot per paid pack line or manual grant, immutable
--   session_credit_entries        append-only movements; unique key per movement so a redelivered
--                                 event or a replayed cron run never debits or expires twice
--
-- RLS ENABLE + FORCE with the tenant policy on both (and the migration bypass). The append-only
-- triggers allow a DELETE only for the academy being erased (docs/policies/tenant-erasure.md).

ALTER TABLE products ADD COLUMN IF NOT EXISTS validity_days integer NULL;

CREATE TABLE session_credit_lots (
  id            uuid PRIMARY KEY,                -- public id scl_…
  tenant_id     uuid NOT NULL,
  scope_id      uuid NOT NULL,                   -- where the athlete's billing sits
  scope_path    ltree NOT NULL,
  athlete_id    uuid NOT NULL,
  source        text NOT NULL CHECK (source IN ('pack', 'manual')),
  source_key    text NOT NULL,                   -- pack:<invoice>:<line> | the grant's idempotency key
  invoice_id    uuid NULL,                       -- the paid invoice of a pack
  product_id    uuid NULL,
  units_granted integer NOT NULL CHECK (units_granted > 0),
  granted_at    timestamptz NOT NULL,
  expires_on    date NULL,                       -- the last day it can be used; NULL = never lapses
  reason        text NOT NULL DEFAULT '',        -- a manual grant's reason (staff free text)
  granted_by    uuid NULL,
  UNIQUE (tenant_id, source_key)
);
CREATE INDEX session_credit_lots_athlete_idx ON session_credit_lots (tenant_id, athlete_id);
CREATE INDEX session_credit_lots_expiry_idx ON session_credit_lots (tenant_id, expires_on) WHERE expires_on IS NOT NULL;
CREATE INDEX IF NOT EXISTS session_credit_lots_tenant_idx ON session_credit_lots (tenant_id);
CREATE INDEX IF NOT EXISTS session_credit_lots_scope_path_gist ON session_credit_lots USING GIST (scope_path);

CREATE TABLE session_credit_entries (
  id           uuid PRIMARY KEY,                 -- public id sce_…
  tenant_id    uuid NOT NULL,
  lot_id       uuid NOT NULL,
  athlete_id   uuid NOT NULL,
  kind         text NOT NULL CHECK (kind IN ('grant', 'debit', 'reversal', 'expiry', 'void')),
  units        integer NOT NULL CHECK (units <> 0),
  key          text NOT NULL,                    -- one movement, once (event / cron / grant key)
  session_ref  uuid NULL,                        -- the session a debit / reversal belongs to
  reason       text NOT NULL DEFAULT '',
  actor_user_id uuid NULL,
  created_at   timestamptz NOT NULL,
  UNIQUE (tenant_id, key)
);
CREATE INDEX session_credit_entries_lot_idx ON session_credit_entries (tenant_id, lot_id);
CREATE INDEX session_credit_entries_session_idx ON session_credit_entries (tenant_id, athlete_id, session_ref) WHERE session_ref IS NOT NULL;
CREATE INDEX IF NOT EXISTS session_credit_entries_tenant_idx ON session_credit_entries (tenant_id);

ALTER TABLE session_credit_lots ENABLE ROW LEVEL SECURITY;
ALTER TABLE session_credit_lots FORCE ROW LEVEL SECURITY;
CREATE POLICY session_credit_lots_tenant_isolation ON session_credit_lots
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY session_credit_lots_migration_bypass ON session_credit_lots
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

ALTER TABLE session_credit_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE session_credit_entries FORCE ROW LEVEL SECURITY;
CREATE POLICY session_credit_entries_tenant_isolation ON session_credit_entries
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY session_credit_entries_migration_bypass ON session_credit_entries
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

CREATE OR REPLACE FUNCTION session_credit_lots_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF TG_LEVEL = 'ROW' AND OLD.tenant_id::text = current_setting('app.erasing_tenant', true) THEN RETURN OLD; END IF;
  END IF;
  RAISE EXCEPTION 'session_credit_lots is append-only';
END $$;
CREATE TRIGGER session_credit_lots_no_update BEFORE UPDATE OR DELETE ON session_credit_lots FOR EACH ROW EXECUTE FUNCTION session_credit_lots_append_only();
CREATE TRIGGER session_credit_lots_no_truncate BEFORE TRUNCATE ON session_credit_lots FOR EACH STATEMENT EXECUTE FUNCTION session_credit_lots_append_only();

CREATE OR REPLACE FUNCTION session_credit_entries_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF TG_LEVEL = 'ROW' AND OLD.tenant_id::text = current_setting('app.erasing_tenant', true) THEN RETURN OLD; END IF;
  END IF;
  RAISE EXCEPTION 'session_credit_entries is append-only';
END $$;
CREATE TRIGGER session_credit_entries_no_update BEFORE UPDATE OR DELETE ON session_credit_entries FOR EACH ROW EXECUTE FUNCTION session_credit_entries_append_only();
CREATE TRIGGER session_credit_entries_no_truncate BEFORE TRUNCATE ON session_credit_entries FOR EACH STATEMENT EXECUTE FUNCTION session_credit_entries_append_only();

-- A lot never goes below zero, whatever the writer did (checked once per transaction).
CREATE OR REPLACE FUNCTION session_credit_lot_not_negative() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE remaining bigint;
BEGIN
  SELECT COALESCE(SUM(units), 0) INTO remaining
    FROM session_credit_entries WHERE tenant_id = NEW.tenant_id AND lot_id = NEW.lot_id;
  IF remaining < 0 THEN
    RAISE EXCEPTION 'session credit lot % would go negative', NEW.lot_id;
  END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER session_credit_lot_not_negative AFTER INSERT ON session_credit_entries
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION session_credit_lot_not_negative();
