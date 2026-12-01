-- ACA-2715: SSO-aware outside-assistant connections and step-up (services/id/identity/src/modules/identity/actions/oauth).
-- Each grant keeps how the consenting session was made (`signed_in_with`, a SignInMethod word:
-- `sso`, `passkey`, `uae_pass`, `password` ...) and when that session last proved the factor the
-- consent relied on (`step_up_at`). Every use of the grant judges both again against the academy's
-- (and its organization's) sign-in policy, so single sign-on or a second factor required later
-- stops a grant made without it. A word and a time only: no factor, code or address is stored.
-- Grants from before this migration have neither and are refused wherever a policy applies (the
-- person connects again); `ai.oauth` is off in production, so none exist there.
ALTER TABLE oauth_grants ADD COLUMN IF NOT EXISTS signed_in_with text NULL
  CHECK (signed_in_with IS NULL OR signed_in_with ~ '^[a-z_]{2,20}$');
ALTER TABLE oauth_grants ADD COLUMN IF NOT EXISTS step_up_at timestamptz NULL;
