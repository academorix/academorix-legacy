-- Boost approval, round 2 (ACA-1521 s1, CTO ruling 29 Nov). Number 55: 54 is the boost results; no
-- other branch on the hub uses 55 in marketing (checked 29 Nov).
--
--   approval_step_up  the reference of the step-up the approver proved when they approved a boost they
--                     made or sent ("You submit it, so you approve it"): `sup_` and 32 hex, a hash of the
--                     session and the moment (boost-approval.ts `stepUpReference`), never the session id,
--                     a code or a person's detail. NULL when another member approved it.
--
-- The two-person CHECK of migration 52 now lets the approver be the member who made or sent the boost
-- only with that reference: the server decides (the academy's "Require a second approver for boosts"
-- setting, the step-up), and the database refuses an own approval that has none. A reference is spent
-- once: the unique index stops one step-up approving two boosts (each own approval asks again).
ALTER TABLE boosts ADD COLUMN approval_step_up text NULL;

ALTER TABLE boosts
  ADD CONSTRAINT boosts_approval_step_up_check
    CHECK (approval_step_up IS NULL
      OR (approval_step_up ~ '^sup_[0-9a-f]{32}$' AND approved_by IS NOT NULL));

ALTER TABLE boosts DROP CONSTRAINT boosts_two_person_check;
ALTER TABLE boosts ADD CONSTRAINT boosts_two_person_check
  CHECK (approved_by IS NULL
    OR approval_step_up IS NOT NULL
    OR (approved_by <> created_by AND approved_by IS DISTINCT FROM submitted_by));

CREATE UNIQUE INDEX boosts_approval_step_up_once ON boosts (approval_step_up)
  WHERE approval_step_up IS NOT NULL;
