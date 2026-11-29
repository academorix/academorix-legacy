-- identity: "Open in console" from the mobile app (spec 054 OD-4, owner decision 2026-10-18,
-- row 4.39). The app mints a one-time token (60 s, single use) bound to its session and active
-- academy; the console redeems it for a child session (parentSessionId, migration 19). Only the
-- token's SHA-256 is stored. Global like the rest of identity's tables; enforced in code
-- (console-handoff.ts).
CREATE TABLE IF NOT EXISTS console_handoff_tokens (
  token_hash text PRIMARY KEY,
  session_id text NOT NULL REFERENCES "session" ("id") ON DELETE CASCADE,
  tenant_id text NOT NULL,
  expires_at timestamptz NOT NULL,
  used_at timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS console_handoff_tokens_expires_idx ON console_handoff_tokens (expires_at);
