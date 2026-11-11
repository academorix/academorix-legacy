-- identity: sign-in for the desktop app through the system browser (backlog 3D.4, ADR 0013).
-- The signed-in browser mints a one-time code (60 s, single use) bound to its session, the
-- app's PKCE challenge and the app's state; the app exchanges it for a session of its own.
-- Only SHA-256 hashes of the code and the state are stored. The code dies with the browser
-- session that minted it (cascade). Global like the rest of identity's tables; enforced in code
-- (desktop-sign-in.ts). `tenant_id` is the academy active in the browser when the code was
-- minted (from AuthData, never from the request); membership is re-checked at the exchange.
CREATE TABLE IF NOT EXISTS desktop_sign_in_codes (
  code_hash text PRIMARY KEY,
  session_id text NOT NULL REFERENCES "session" ("id") ON DELETE CASCADE,
  tenant_id text NULL,
  state_hash text NOT NULL,
  code_challenge text NOT NULL,
  expires_at timestamptz NOT NULL,
  used_at timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS desktop_sign_in_codes_expires_idx ON desktop_sign_in_codes (expires_at);
