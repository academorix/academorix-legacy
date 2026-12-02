-- people, step 33 (ACA-2769 c1, SAFEGUARDING; CTO ruling 1 Dec 2026): a guardian link can end because
-- the person deleted their account (`account_deleted`).
--
-- identity's account deletion runs the one removal (academy-removal.ts endAccess) in every academy the
-- person belongs to, and that removal calls people `endGuardianLinks` with the cause. Migration 32 allowed
-- only removed | left | deprovisioned, so every account deletion of a guardian failed partway through.
-- The cause is its own category, never folded into `left` or `deprovisioned`: staff confirming a later
-- return see the truth ("account deleted", a date and that category only, never a detail).
--
-- 1. Migration 32 is never edited (CTO ruling): this step widens its three CHECKs. They were written
--    inline, so Postgres named them; each is found by its table and column and replaced by a named one.
-- 2. guardian_return_holds.address_key (ACA-2769 c1; keyed in k1, CTO 1 Dec 2026, privacy): on a hold an
--    account deletion opened, HMAC-SHA-256 of the academy's id and the normalised address under a key
--    derived with HKDF-SHA-256 from a deployed base secret (return-hold-address-key-rule.ts), never the
--    address itself and never a plain hash. After the erase the old account no longer holds the address,
--    so the person can come back as a NEW account; people's guardian write (`saveGuardian`) and the
--    own-login acceptance find a LIVE key and open the same hold on the new account before any link is
--    written, so a re-link needs a fresh invite that staff confirm. Kept for safeguarding: see AGENTS.md
--    PII.
-- 3. address_key_version: which base-secret generation derived the key (a number derived from the secret,
--    never from input). During a rotation a match tries the current and the previous generation and
--    re-keys the hold to the current one in the same transaction.
-- 4. address_key_expires_at: 12 months after the hold opened, written once with the key and never moved
--    (not by a repeat, a re-open or a merge). The daily cron `people-return-hold-address-key-purge` clears
--    the key and its version once expired; the expiry stays as the record that a key existed, so it is
--    never written again, and the hold (ids, a time, a category) stays and matches no one. A confirmed
--    return clears the key at once (invites.ts `closeReturnHold`). A key is never stored without its
--    version and expiry.
--
-- No row changes; the trigger and the RLS policies of step 32 are untouched.
--
-- Number 33: 31 is taken on a branch in flight (medical notes move), 32 is the guardian link end. Edited
-- in place by ACA-2769 k1 (Lukas, 1 Dec 2026): 33 is in the promo2 train but has never been applied on
-- development, staging or production (only on ephemeral box test databases).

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

ALTER TABLE guardian_return_holds
  ADD COLUMN address_key text NULL,
  ADD COLUMN address_key_version smallint NULL,
  ADD COLUMN address_key_expires_at timestamptz NULL;

ALTER TABLE guardian_return_holds ADD CONSTRAINT guardian_return_holds_address_key_complete
  CHECK (address_key IS NULL
         OR (address_key_version BETWEEN 1 AND 32767 AND address_key_expires_at IS NOT NULL));

-- A match looks for any live key of the address, open or closed hold (a closed one may still need
-- re-keying during a rotation).
CREATE INDEX guardian_return_holds_address_key_idx ON guardian_return_holds (tenant_id, address_key)
  WHERE address_key IS NOT NULL;

-- The purge finds expired keys by their expiry.
CREATE INDEX guardian_return_holds_address_key_expiry_idx
  ON guardian_return_holds (address_key_expires_at) WHERE address_key IS NOT NULL;
