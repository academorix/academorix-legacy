-- ACA-671 (CN-18): every freeze or injury pause on a membership, once per membership and dates, so
-- the desk's freeze review and the family's yearly freeze cap can count the days already used this
-- year (`daysUsedThisYear` was always 0). Written in the pause's own transaction by both the family
-- freeze and the staff pause; replays add nothing (unique on membership + dates). Append-only: a
-- freeze moves billing and lots, so its record is never edited or removed. No name, contact or free
-- text about health: the kind is a fixed code (freeze | injury); the staff reason stays in the audit.
--
-- RLS ENABLE + FORCE, tenant isolation + migration bypass (as `entitlement_extensions`).

CREATE TABLE membership_freezes (
  id            uuid PRIMARY KEY,
  tenant_id     uuid NOT NULL,
  membership_id uuid NOT NULL,                  -- mem_… (no FK: a purge may drop the membership)
  from_on       date NOT NULL,
  until_on      date NOT NULL CHECK (until_on >= from_on),
  days          integer NOT NULL CHECK (days > 0),
  kind          text NOT NULL CHECK (kind IN ('freeze', 'injury')),
  actor_user_id uuid NULL,                      -- null = system
  at            timestamptz NOT NULL,
  CONSTRAINT membership_freezes_once UNIQUE (tenant_id, membership_id, from_on, until_on)
);
CREATE INDEX IF NOT EXISTS membership_freezes_tenant_idx ON membership_freezes (tenant_id);
CREATE INDEX membership_freezes_membership_idx ON membership_freezes (tenant_id, membership_id, from_on);
ALTER TABLE membership_freezes ENABLE ROW LEVEL SECURITY;
ALTER TABLE membership_freezes FORCE ROW LEVEL SECURITY;
CREATE POLICY membership_freezes_tenant_isolation ON membership_freezes
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY membership_freezes_migration_bypass ON membership_freezes
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
CREATE TRIGGER membership_freezes_no_update BEFORE UPDATE OR DELETE ON membership_freezes FOR EACH ROW EXECUTE FUNCTION entitlement_append_only();
CREATE TRIGGER membership_freezes_no_truncate BEFORE TRUNCATE ON membership_freezes FOR EACH STATEMENT EXECUTE FUNCTION entitlement_append_only();
