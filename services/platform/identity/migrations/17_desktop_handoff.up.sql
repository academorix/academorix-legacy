-- identity: the desktop app's sign-in handoff (docs/adr/0021, backlog 3D.4).
-- The desktop app (Tauri) signs a member in through the SYSTEM browser, so passkeys, Google /
-- Apple and UAE PASS work with the real web origin. The signed-in browser asks for a one-time
-- code (POST /identity/desktop/handoff) bound to the PKCE challenge the app generated; the app
-- exchanges the code plus its verifier for its own session (POST /identity/desktop/handoff/exchange).
-- Global by design (like "session"): a row belongs to a user, not an academy. Only the SHA-256 of
-- the code is stored, never the code. A row lives 2 minutes and is deleted on use.
CREATE TABLE IF NOT EXISTS desktop_handoffs (
  -- SHA-256 hex of the one-time code the browser hands to the app. Lookup key of the exchange.
  code_hash text PRIMARY KEY,
  -- The member the code signs in (Better Auth user id).
  user_id text NOT NULL REFERENCES "user" (id) ON DELETE CASCADE,
  -- base64url(SHA-256(verifier)) the app sent when it opened the browser; the exchange must prove the verifier.
  challenge text NOT NULL,
  -- The academy the browser session had open, copied onto the app's new session (a hint; membership is re-checked on every request).
  active_tenant_id text NULL,
  -- The second factor the browser session's sign-in completed (identity/second-factor.ts), copied so the app's session is as strong, not stronger.
  second_factor text NULL,
  -- Codes die 2 minutes after issue; the exchange refuses an older row and issuing sweeps expired ones.
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
-- Access path: the sweep on issue (delete expired rows) and "how many open codes does this member hold".
CREATE INDEX IF NOT EXISTS desktop_handoffs_expires_idx ON desktop_handoffs (expires_at);
CREATE INDEX IF NOT EXISTS desktop_handoffs_user_idx ON desktop_handoffs (user_id);
