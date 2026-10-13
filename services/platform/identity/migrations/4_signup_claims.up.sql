-- identity: sign-up claims — how the tab that started a sign-up learns that the address was
-- verified on ANOTHER device (the emailed link opened on a phone). Global by design, like "user":
-- there is no tenant before the academy exists.
--
-- The claim itself (≥ 128 random bits, base64url) lives only in the signing-up tab; this table
-- keeps its SHA-256 (hex). It answers one bit ("verified yet?") and is never exchanged for a
-- session. A claim for an address that already had a verified account is stored with neither
-- user_id nor email, so it never answers true (no enumeration).
CREATE TABLE signup_claims (
  claim_hash  text PRIMARY KEY,                                  -- sha256(claim), hex
  user_id     text REFERENCES "user" ("id") ON DELETE CASCADE,   -- password sign-up / unverified re-sign-up
  email       text,                                              -- magic-link sign-up: the account doesn't exist yet
  created_at  timestamptz NOT NULL DEFAULT now(),
  expires_at  timestamptz NOT NULL,                              -- created_at + 30 min
  used_at     timestamptz                                        -- first time it answered verified
);

CREATE INDEX signup_claims_expires_at ON signup_claims (expires_at);
