-- ACA-2773: removing someone ends their access now; leaving an academy; deprovisioning ends sessions.
--
-- Numbered 49: the identity wave branches stacked after this one carry 43..48 (staff factor reset,
-- refresh token families, session rotation, account changes, sign-in history, trusted devices), and
-- 39, 40 and 42 are taken on other lines. 49 is free on every line (the check refuses duplicates).
--
-- An academy membership now records how it ended. `status` stays free text (active | pending |
-- suspended | left | removed); every membership read filters status = 'active', so an ended row is
-- inert at once. The row is kept, not deleted: the audit trail and "who removed whom" outlive it,
-- and a later invite (addMembership) makes the same row active again with these three cleared.
--
--   ended_at   when the membership ended
--   ended_by   who ended it (usr_… of the owner / admin who removed the person, the person who
--              left, or the person themself for a directory deprovisioning: no actor of ours)
--   end_cause  removed | left | deprovisioned (academy-removal-rule.ts)
--
-- No new personal data: a user id and a time (the PII table in AGENTS.md lists the row).
ALTER TABLE memberships ADD COLUMN IF NOT EXISTS ended_at timestamptz NULL;
ALTER TABLE memberships ADD COLUMN IF NOT EXISTS ended_by text NULL;
ALTER TABLE memberships ADD COLUMN IF NOT EXISTS end_cause text NULL;
ALTER TABLE memberships DROP CONSTRAINT IF EXISTS memberships_end_cause_check;
ALTER TABLE memberships ADD CONSTRAINT memberships_end_cause_check
  CHECK (end_cause IS NULL OR end_cause IN ('removed', 'left', 'deprovisioned'));
