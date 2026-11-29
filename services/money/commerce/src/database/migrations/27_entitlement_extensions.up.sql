-- Spec 058 E.37: a freeze / injury pause moves the expiry of the athlete's live lots out by the
-- freeze days. Grants stay append-only: the one change allowed is moving `expires_on` LATER, and
-- only when an `entitlement_extensions` row records that exact move (from → to, who, why, which
-- freeze). The extension rows are themselves append-only, so the history of every expiry is kept.
-- No name, contact or free text about health: the reason is a fixed code (freeze | injury).

CREATE TABLE entitlement_extensions (
  id            uuid PRIMARY KEY,
  tenant_id     uuid NOT NULL,
  grant_id      uuid NOT NULL REFERENCES entitlement_grants (id),
  freeze_key    text NOT NULL,                  -- freeze:<membership>:<from>:<until>
  days          integer NOT NULL CHECK (days > 0),
  from_expires  date NOT NULL,
  to_expires    date NOT NULL CHECK (to_expires > from_expires),
  reason        text NOT NULL CHECK (reason IN ('freeze', 'injury')),
  actor_user_id uuid NULL,                      -- null = system
  at            timestamptz NOT NULL,
  CONSTRAINT entitlement_extensions_once UNIQUE (tenant_id, grant_id, freeze_key)
);
CREATE INDEX entitlement_extensions_grant_idx ON entitlement_extensions (tenant_id, grant_id);
CREATE INDEX IF NOT EXISTS entitlement_extensions_tenant_idx ON entitlement_extensions (tenant_id);
ALTER TABLE entitlement_extensions ENABLE ROW LEVEL SECURITY;
ALTER TABLE entitlement_extensions FORCE ROW LEVEL SECURITY;
CREATE POLICY entitlement_extensions_tenant_isolation ON entitlement_extensions
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY entitlement_extensions_migration_bypass ON entitlement_extensions
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
CREATE TRIGGER entitlement_extensions_no_update BEFORE UPDATE OR DELETE ON entitlement_extensions FOR EACH ROW EXECUTE FUNCTION entitlement_append_only();
CREATE TRIGGER entitlement_extensions_no_truncate BEFORE TRUNCATE ON entitlement_extensions FOR EACH STATEMENT EXECUTE FUNCTION entitlement_append_only();

-- Grants: append-only, except a recorded extension of `expires_on` (nothing else may change).
CREATE OR REPLACE FUNCTION entitlement_grant_extend_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND OLD.expires_on IS NOT NULL AND NEW.expires_on > OLD.expires_on
     AND to_jsonb(NEW) - 'expires_on' = to_jsonb(OLD) - 'expires_on'
     AND EXISTS (SELECT 1 FROM entitlement_extensions x
                  WHERE x.tenant_id = NEW.tenant_id AND x.grant_id = NEW.id
                    AND x.from_expires = OLD.expires_on AND x.to_expires = NEW.expires_on) THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION '% is append-only', TG_TABLE_NAME;
END $$;
DROP TRIGGER entitlement_grants_no_update ON entitlement_grants;
CREATE TRIGGER entitlement_grants_no_update BEFORE UPDATE OR DELETE ON entitlement_grants FOR EACH ROW EXECUTE FUNCTION entitlement_grant_extend_only();
