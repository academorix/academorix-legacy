-- ACA-2769: an account deletion ends every membership the person holds.
--
-- Numbered 59 in the one identity sequence of the identity stack on development (58 is
-- token_revocation_check_pauses). 47 is the membership end record, 48 who ended it.
--
-- Before this, asking for account deletion ended no membership: the person's grants and API keys
-- stayed live until (and after) the erase job. Now the deletion request, and again the erase job,
-- end each membership as `left` with this cause (identity/account-deletion-access.ts).
--
--   end_cause  removed | left | deprovisioned | account_deleted (academy-removal-rule.ts)
--
-- No new personal data: a fixed word (the PII table in AGENTS.md lists the row).
ALTER TABLE memberships DROP CONSTRAINT IF EXISTS memberships_end_cause_check;
ALTER TABLE memberships ADD CONSTRAINT memberships_end_cause_check
  CHECK (end_cause IS NULL OR end_cause IN ('removed', 'left', 'deprovisioned', 'account_deleted'));
