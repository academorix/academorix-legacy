-- people, step 33 (ACA-2769 c1, SAFEGUARDING; CTO ruling 1 Dec 2026): a guardian link can end because
-- the person deleted their account (`account_deleted`).
--
-- identity's account deletion runs the one removal (academy-removal.ts endAccess) in every academy the
-- person belongs to, and that removal calls people `endGuardianLinks` with the cause. Migration 32 allowed
-- only removed | left | deprovisioned, so every account deletion of a guardian failed partway through.
-- The cause is its own category, never folded into `left` or `deprovisioned`: staff confirming a later
-- return see the truth ("account deleted", a date and that category only, never a detail).
--
-- Migration 32 is never edited (CTO ruling): this step widens its three CHECKs. They were written inline,
-- so Postgres named them; each is found by its table and column and replaced by a named one.
-- 2. guardian_return_holds.address_key: on a hold an account deletion opened, SHA-256 of the academy's id
--    and the normalised address (core.ts `returnHoldAddressKey`), never the address itself. After the
--    erase the old account no longer holds the address, so the person can come back as a NEW account;
--    people's guardian write (`saveGuardian`) finds the key and opens the same hold on the new account
--    before any link is written, so a re-link needs a fresh invite that staff confirm. A one-way key of
--    an address kept after the erase, for safeguarding (CTO ruling 1 Dec 2026): see AGENTS.md PII.
--
-- No row changes; the trigger and the RLS policies of step 32 are untouched.
--
-- Number 33: 31 is taken on a branch in flight (medical notes move), 32 is the guardian link end.

DO $$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT c.conrelid::regclass AS tbl, c.conname
      FROM pg_constraint c
     WHERE c.contype = 'c'
       AND ((c.conrelid = 'guardian_links'::regclass
             AND pg_get_constraintdef(c.oid) LIKE '%end_cause%')
         OR (c.conrelid = 'guardian_return_holds'::regclass
             AND pg_get_constraintdef(c.oid) LIKE '%end_cause%')
         OR (c.conrelid = 'family_invites'::regclass
             AND pg_get_constraintdef(c.oid) LIKE '%readmission_cause%'))
  LOOP
    EXECUTE format('ALTER TABLE %s DROP CONSTRAINT %I', r.tbl, r.conname);
  END LOOP;
END $$;

ALTER TABLE guardian_links ADD CONSTRAINT guardian_links_end_cause_check
  CHECK (end_cause IN ('removed', 'left', 'deprovisioned', 'account_deleted'));
ALTER TABLE guardian_return_holds ADD CONSTRAINT guardian_return_holds_end_cause_check
  CHECK (end_cause IN ('removed', 'left', 'deprovisioned', 'account_deleted'));
ALTER TABLE family_invites ADD CONSTRAINT family_invites_readmission_cause_check
  CHECK (readmission_cause IN ('removed', 'left', 'deprovisioned', 'account_deleted'));

ALTER TABLE guardian_return_holds ADD COLUMN address_key text NULL;
CREATE INDEX guardian_return_holds_address_key_idx ON guardian_return_holds (tenant_id, address_key)
  WHERE address_key IS NOT NULL AND cleared_at IS NULL;
