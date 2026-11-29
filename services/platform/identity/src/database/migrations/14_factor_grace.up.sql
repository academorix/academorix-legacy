-- The Factor Gate's grace start per membership (spec 044 Requirement 7.3): when identity first
-- saw the academy's Security Policy require a second factor of this member. Set once by
-- `GET /identity/me/security` (identity/security.ts); cleared when the policy stops applying, so
-- a re-introduced requirement starts a fresh grace period. Covered by the memberships RLS policy.
ALTER TABLE memberships ADD COLUMN IF NOT EXISTS factor_grace_started_at timestamptz NULL;
