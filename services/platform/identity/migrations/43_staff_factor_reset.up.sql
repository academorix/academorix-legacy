-- ACA-2767: an academy owner or admin resets a staff member's second step (staff-factor-reset.ts).
--
-- Numbered 43: 41 is the operator factor reset of this line, 42 is left to the self-serve member
-- recovery of the same wave (ACA-2768), and train 22d moves the lockout migrations to 38 / 39 (see 41's
-- header). The migration check refuses only duplicates.
--
-- The reset itself deletes the member's passkeys, authenticator, backup codes, code lockout and
-- sessions (global account tables, as the operator reset does). What it leaves on the membership of
-- the academy that reset it:
--   factor_reset_at           when it happened
--   factor_reset_by           usr_… of the owner or admin who did it (the audit log has the reason)
--   factor_reset_enrol_until  the end of the 7-day window in which the member's next sign-in sets up
--                             a new factor first: set-up is due at once (enrolmentDue, academy access
--                             withheld; security-status.ts, factor-enforcement.ts), with or without the
--                             academy's own factor policy. Read only while the account has no factor.
-- Covered by the memberships RLS policy (ENABLE + FORCE, migration 2): the active tenant or the row's
-- own user. A reset is refused for an account with a membership of any other academy, so these
-- columns are only ever set on the one membership the account has.
ALTER TABLE memberships ADD COLUMN IF NOT EXISTS factor_reset_at timestamptz NULL;
ALTER TABLE memberships ADD COLUMN IF NOT EXISTS factor_reset_by text NULL;
ALTER TABLE memberships ADD COLUMN IF NOT EXISTS factor_reset_enrol_until timestamptz NULL;
