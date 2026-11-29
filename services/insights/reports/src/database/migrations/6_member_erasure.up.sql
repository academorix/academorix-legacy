-- Account erasure (identity `account-erased`, DPIA C8, ACA-2104). When a member's account is
-- erased, reports masks its own copies of them: `rpt_people` (staff / payer name + e-mail) and,
-- when the member is an adult athlete's own login, that athlete's `rpt_athletes` row (name and
-- photo). `erased_at` marks a masked row so a late or redelivered owner event (staff-changed,
-- athlete-registered, the internal syncs) never writes the name, e-mail or photo back.
ALTER TABLE rpt_people ADD COLUMN erased_at timestamptz NULL;
ALTER TABLE rpt_athletes ADD COLUMN erased_at timestamptz NULL;
