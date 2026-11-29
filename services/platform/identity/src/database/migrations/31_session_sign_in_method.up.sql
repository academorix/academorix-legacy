-- Sign-in by realm, step e (docs/plans/signin-by-realm-2026-11-16.md): per-realm policy.
--
-- A session records how it was made (`signInMethod`: password, email_link, email_code, passkey,
-- google, apple, uae_pass, sso) and whether the identity provider said it proved a second factor
-- (`providerMfa`, single sign-on only), so a realm's required methods and second-factor rule
-- can be applied on its hosts. Stamped by the session create hook and the single-sign-on
-- hand-off; a host-bound child session copies its parent's. Never input.
ALTER TABLE "session" ADD COLUMN IF NOT EXISTS "signInMethod" text NULL;
ALTER TABLE "session" ADD COLUMN IF NOT EXISTS "providerMfa" boolean NOT NULL DEFAULT false;
