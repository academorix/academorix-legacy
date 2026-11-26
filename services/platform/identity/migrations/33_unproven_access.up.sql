-- identity: an address that becomes verified by any path other than its own verification link
-- loses every credential and session that existed before the proof (ACA-2430).
--
-- Why: wherever sign-up is open, anyone can register someone else's address with a password of their
-- own (unverified, so it cannot sign in). If the real owner later proves the address another way
-- (a magic link, an invite, a provider, an operator), that password would still be there and
-- would now sign in to an account that gains grants over children's data. The proof must leave
-- the account with no credential the proving person did not choose.
--
-- The one exception is the verification link emailed for this very sign-up: identity writes a
-- one-time mark for the user just before Better Auth verifies it (`beforeEmailVerification`);
-- the trigger consumes that mark and leaves the credential alone, so a legitimate password
-- sign-up still works. Every other route (Better Auth's magic link, a provider link, our own
-- SQL: invite acceptance, operator, SCIM, SSO) fires the trigger and purges.
--
-- Global by design, like "user": credentials are not tenant data.
CREATE TABLE email_verification_marks (
  user_id    text PRIMARY KEY REFERENCES "user" ("id") ON DELETE CASCADE,
  expires_at timestamptz NOT NULL
);

CREATE FUNCTION purge_unproven_access() RETURNS trigger AS $$
BEGIN
  IF OLD."emailVerified" IS NOT TRUE AND NEW."emailVerified" IS TRUE THEN
    -- Its own verification link: the mark is single use.
    DELETE FROM email_verification_marks WHERE user_id = NEW."id" AND expires_at > now();
    IF FOUND THEN
      RETURN NEW;
    END IF;
    DELETE FROM "account" WHERE "userId" = NEW."id" AND "providerId" = 'credential';
    DELETE FROM "session" WHERE "userId" = NEW."id";
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER user_purge_unproven_access
  AFTER UPDATE OF "emailVerified" ON "user"
  FOR EACH ROW EXECUTE FUNCTION purge_unproven_access();
