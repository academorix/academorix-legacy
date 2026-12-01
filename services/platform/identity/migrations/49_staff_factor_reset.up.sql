-- ACA-2767: an academy owner or admin resets a staff member's second step (staff-factor-reset.ts).
--
-- Numbered 49 in the one identity sequence of the identity stack on development (ACA-2763 r2:
-- 42 is wasnt_me_links, 43-44 ai-day1 w4; 46 in s1 on train 22d), renumbered
-- once in wave order above train 22d's 41 (43 on the w4 line).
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
