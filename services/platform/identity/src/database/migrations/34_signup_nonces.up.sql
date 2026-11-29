-- identity: the browser that made a password sign-up proves it with a cookie nonce (ACA-2430).
--
-- Migration 33 purges the credential and sessions of an address that becomes verified by any
-- route other than "its own verification link". "Its own" used to mean any click on a
-- /verify-email link, which also covered a link the attacker's sign-up caused to be mailed to the
-- victim, a repeated sign-up, and an operator's resend. It now means: the click comes from the
-- browser that created the credential. `POST /signup/account` sets an httpOnly cookie holding a
-- random nonce; only the SHA-256 of it is stored here, tied to the user, expiring with the link
-- (24 h). `beforeEmailVerification` writes migration 33's mark only when the request's cookie
-- hashes to this row, and the row is consumed (single use). Any other click, on any device,
-- reaches the trigger without a mark and purges.
--
-- Global by design, like "user": credentials are not tenant data. No personal data; only a hash.
CREATE TABLE signup_nonces (
  user_id    text PRIMARY KEY REFERENCES "user" ("id") ON DELETE CASCADE,
  nonce_hash text NOT NULL,                       -- sha256(nonce), hex
  expires_at timestamptz NOT NULL                 -- created + 24 h, like the verification link
);

CREATE INDEX signup_nonces_expires_at ON signup_nonces (expires_at);
