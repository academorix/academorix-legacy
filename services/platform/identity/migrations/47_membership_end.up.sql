-- ACA-2773: removing someone ends their access now; leaving an academy; deprovisioning ends sessions.
--
-- Numbered 47 in the one identity sequence of the identity stack on development (ACA-2763 r2:
-- 42 is wasnt_me_links, 43-44 ai-day1 w4; 44 in s1 on train 22d), renumbered
-- once in wave order above train 22d's 41 (49 on the w2 line).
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
