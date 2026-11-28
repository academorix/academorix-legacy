-- Sign-in by realm, AuthRealmStates F: a single sign-on step-up before a record that names a person.
--
-- In an authority's (or an organization's) realm a recent sign-in is not enough to open a named
-- record: the person confirms again through the realm's own identity provider, and the session is
-- stamped with when they did (`ssoStepUpAt`, lib/step-up.ts `hasFreshSsoStepUp`: ten minutes). Set
-- only by identity when the provider's verified answer names the person who asked, for the session
-- that asked (sso-step-up.ts); never input, never copied to another session.
ALTER TABLE "session" ADD COLUMN IF NOT EXISTS "ssoStepUpAt" timestamptz NULL;

-- A provider round trip may now be a step-up: it carries the session to stamp and the path of the
-- realm host to come back to (checked against the realm's own hosts when it starts).
ALTER TABLE sso_states DROP CONSTRAINT IF EXISTS sso_states_purpose_check;
ALTER TABLE sso_states ADD CONSTRAINT sso_states_purpose_check
  CHECK (purpose IN ('sign_in', 'test', 'step_up'));
ALTER TABLE sso_states ADD COLUMN IF NOT EXISTS session_id text NULL;
ALTER TABLE sso_states ADD COLUMN IF NOT EXISTS return_path text NULL;
