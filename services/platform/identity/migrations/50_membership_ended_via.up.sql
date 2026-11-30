-- ACA-2773 D2: a removal by the academy is not undone by the person's organization.
--
-- Numbered 50: 49 is the membership end record on this line; 43..48 are on the later identity wave
-- branches and 39, 40 and 42 on other lines. 50 is free on every line (the check refuses duplicates).
--
-- Before this, an organization's sync (every single sign-on sign-in with a role, every SCIM
-- recompute, an organization role or reach change) called addMembership, which made an ended
-- membership active again and cleared its end record, and the organization's grant came back: a
-- person the academy removed, or who left, was back just by signing in through their organization.
--
--   ended_via  academy | organization: who ended the membership.
--              academy       "Remove from academy" or "Leave this academy": an organization's sync
--                            leaves the membership ended (addMembership `organization`) and gives no
--                            organization grant there; only the academy brings the person back (an
--                            invite, which clears the end record as before).
--              organization  the organization took away the person's only way in (its owner, admin
--                            or directory): the organization giving access back makes it active.
--
-- Null for a membership that never ended. No personal data: a fixed word (the PII table in AGENTS.md
-- lists the row).
ALTER TABLE memberships ADD COLUMN IF NOT EXISTS ended_via text NULL;
ALTER TABLE memberships DROP CONSTRAINT IF EXISTS memberships_ended_via_check;
ALTER TABLE memberships ADD CONSTRAINT memberships_ended_via_check
  CHECK (ended_via IS NULL OR ended_via IN ('academy', 'organization'));
