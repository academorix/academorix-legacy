-- identity: the device proof (ACA-810, ADR 0076). One WebAuthn verifier for the browser's platform
-- passkey and the phone app's native passkey (react-native-passkey); identity/device-proof.ts.
--
-- A device key is NOT a sign-in passkey ("passkey", Better Auth's table): it has its own user handle,
-- is bound for one purpose (Oversight's inspector stamps, Workforce's clock-in), and only proves
-- "this person, this device, owner present" when a product asks. Stored: the public half and what
-- the platform's attestation said (`attestation_verified` is false for `none`, never "ok" for a
-- missing one), the signature counter, the origin the ceremony reported. Never a private key, a face
-- or a finger.
--
-- Global by design, like "user" and "passkey": credentials are not tenant data, and an Oversight
-- official has no tenant (ADR 0057). Code-enforced: every read and write names the user id from
-- AuthData (device-proof-store.ts). Deleted by the account erase (account-erase-job.ts) and with
-- the user row (ON DELETE CASCADE).
CREATE TABLE device_credentials (
  id                    uuid PRIMARY KEY,
  user_id               text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  purpose               text NOT NULL CHECK (purpose IN ('oversight', 'workforce')),
  credential_id         text NOT NULL UNIQUE,            -- base64url, as the platform reports it
  public_key            bytea NOT NULL,                  -- COSE public key
  counter               bigint NOT NULL DEFAULT 0 CHECK (counter >= 0),
  transports            text[] NOT NULL DEFAULT '{}',
  aaguid                text NOT NULL,
  attestation_format    text NOT NULL,
  attestation_verified  boolean NOT NULL,
  device_type           text NOT NULL CHECK (device_type IN ('singleDevice', 'multiDevice')),
  backed_up             boolean NOT NULL,
  origin                text NOT NULL,
  label                 text CHECK (label IS NULL OR char_length(label) <= 60),
  created_at            timestamptz NOT NULL DEFAULT now(),
  last_used_at          timestamptz,
  revoked_at            timestamptz
);

CREATE INDEX device_credentials_live ON device_credentials (user_id, purpose)
  WHERE revoked_at IS NULL;

-- Binding challenges: single use, five minutes, bound to the person and the purpose. Only the
-- SHA-256 of the challenge is kept.
CREATE TABLE device_binding_challenges (
  digest      text PRIMARY KEY,                          -- sha256(challenge), hex
  user_id     text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  purpose     text NOT NULL CHECK (purpose IN ('oversight', 'workforce')),
  expires_at  timestamptz NOT NULL
);

CREATE INDEX device_binding_challenges_user ON device_binding_challenges (user_id, expires_at);
