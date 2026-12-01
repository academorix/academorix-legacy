-- people, step 32 (ACA-2769 b1, SAFEGUARDING): a guardian removed from an academy loses their links to its
-- children, and nothing brings them back without a fresh invite that the academy's staff confirmed.
--
-- 1. guardian_links can be `ended`: the person's access to the academy ended (removed, left, or their
--    organization's directory took it away; identity academy-removal.ts endAccess calls people
--    `endGuardianLinks`). The row is kept for the record with when, who and the cause category; it grants
--    nothing (only `active` does, access.ts). No free-text reason is stored here or anywhere in people.
-- 2. guardian_return_holds: one row per person whose access the academy ended (ids, a time and a category;
--    no name, no contact value, no detail). While it is open (`cleared_at IS NULL`) the trigger below
--    turns any write that would make one of their links `active` or `pending_confirmation` into
--    `pending_claim`, whichever path wrote it (staff linking, a sibling's registration, an import, a
--    handover share, a merge): the link waits for an invite. It is cleared only when the person accepts an
--    invite that staff confirmed after seeing the earlier end's date and category (invites.ts).
-- 3. family_invites.status can be `awaiting_readmission`: an invite made for a held person. No token is
--    usable and no email goes out until staff confirm it (`readmission_confirmed_by` / `_at`); the earlier
--    end's date and category are copied onto it (`readmission_ended_at`, `readmission_cause`).
--
-- Tenant-owned: guardian_return_holds has RLS ENABLE + FORCE with the tenant policy and the migration
-- bypass, like every people table. The trigger function runs as the caller (SECURITY INVOKER), inside the
-- caller's tenant context, which every link write already needs (guardian_links' own WITH CHECK).
--
-- Number 32: 31 is taken on a branch in flight (medical notes move). Encore skips a step numbered at or
-- below the highest applied, so land this after 31, or renumber whichever lands second.

ALTER TABLE guardian_links DROP CONSTRAINT IF EXISTS guardian_links_status_check;
ALTER TABLE guardian_links ADD CONSTRAINT guardian_links_status_check
  CHECK (status IN ('pending_claim', 'pending_confirmation', 'active', 'suspended', 'former', 'ended'));
ALTER TABLE guardian_links ADD COLUMN ended_at timestamptz NULL;
ALTER TABLE guardian_links ADD COLUMN ended_by uuid NULL;
ALTER TABLE guardian_links ADD COLUMN end_cause text NULL
  CHECK (end_cause IN ('removed', 'left', 'deprovisioned'));

CREATE TABLE guardian_return_holds (
  tenant_id  uuid        NOT NULL,
  user_id    uuid        NOT NULL,
  ended_at   timestamptz NOT NULL,
  end_cause  text        NOT NULL CHECK (end_cause IN ('removed', 'left', 'deprovisioned')),
  ended_by   uuid        NULL,
  cleared_at timestamptz NULL,
  cleared_by uuid        NULL,
  PRIMARY KEY (tenant_id, user_id)
);
ALTER TABLE guardian_return_holds ENABLE ROW LEVEL SECURITY;
ALTER TABLE guardian_return_holds FORCE ROW LEVEL SECURITY;
CREATE POLICY guardian_return_holds_tenant_isolation ON guardian_return_holds
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY guardian_return_holds_migration_bypass ON guardian_return_holds
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

CREATE OR REPLACE FUNCTION guardian_links_return_hold() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status IN ('active', 'pending_confirmation') AND EXISTS (
       SELECT 1 FROM guardian_return_holds h
        WHERE h.tenant_id = NEW.tenant_id AND h.user_id = NEW.user_id AND h.cleared_at IS NULL) THEN
    NEW.status := 'pending_claim';
  END IF;
  RETURN NEW;
END $$;
-- `user_id` too (b1v): an account merge moves a link onto the kept account by rewriting its user
-- (account-merge.ts), never its status; a link landing on a held person waits like any other.
CREATE TRIGGER guardian_links_return_hold BEFORE INSERT OR UPDATE OF status, user_id ON guardian_links
  FOR EACH ROW EXECUTE FUNCTION guardian_links_return_hold();

ALTER TABLE family_invites DROP CONSTRAINT IF EXISTS family_invites_status_check;
ALTER TABLE family_invites ADD CONSTRAINT family_invites_status_check
  CHECK (status IN ('held', 'awaiting_approval', 'awaiting_readmission', 'sent', 'accepted', 'revoked',
                    'expired'));
ALTER TABLE family_invites ADD COLUMN readmission_ended_at timestamptz NULL;
ALTER TABLE family_invites ADD COLUMN readmission_cause text NULL
  CHECK (readmission_cause IN ('removed', 'left', 'deprovisioned'));
ALTER TABLE family_invites ADD COLUMN readmission_confirmed_by uuid NULL;
ALTER TABLE family_invites ADD COLUMN readmission_confirmed_at timestamptz NULL;
