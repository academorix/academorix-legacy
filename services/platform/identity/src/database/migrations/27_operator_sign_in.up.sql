-- identity: passwordless sign-in to Ops (owner decision 2026-11-13). An operator asks for a
-- sign-in email; it carries a one-time link AND a six-digit code, both tied to one request row
-- and to the browser that asked (`challenge` = SHA-256 of a verifier that browser keeps). Using
-- either consumes the row; a newer request, five wrong tries or ten minutes void it. Only hashes
-- are stored: of the link's opaque token and of the code (salted with the row id).
--
-- A session made from this row has NO second factor: Ops stays closed until a passkey, an
-- authenticator code or a backup code is proved (lib/support-access.ts). A row exists only for
-- an account that is on the operator roster; the public answer is the same either way.
-- Global like the rest of identity's tables; enforced in code (operator-sign-in.ts). Dies with
-- the account (cascade); rows are swept an hour after they lapse.
CREATE TABLE IF NOT EXISTS operator_sign_in_requests (
  id uuid PRIMARY KEY,
  user_id text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  link_hash text NOT NULL UNIQUE,
  code_hash text NOT NULL,
  challenge text NOT NULL,
  attempts integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  -- consumed (link or code), superseded by a newer request, or voided after five wrong tries
  used_at timestamptz NULL
);
CREATE INDEX IF NOT EXISTS operator_sign_in_requests_user_idx
  ON operator_sign_in_requests (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS operator_sign_in_requests_expires_idx
  ON operator_sign_in_requests (expires_at);
