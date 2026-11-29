-- identity: sign-in on an academy's custom domain (ADR-0014 §4, row 15.23). A custom host can't
-- share the academorix.com cookie, so it signs in by redirect: the auth host mints a one-time code
-- (60 s, single use, PKCE-bound) and the custom host exchanges it for its own session row.
--
-- A custom-host session names its host (revoked when the academy removes the domain) and the
-- session it was minted from (signing out there ends it too, via the cascade). Global like the
-- rest of identity's tables; enforced in code (custom-host-sign-in.ts).
ALTER TABLE "session" ADD COLUMN IF NOT EXISTS "customHost" text NULL;
ALTER TABLE "session" ADD COLUMN IF NOT EXISTS "parentSessionId" text NULL
  REFERENCES "session" ("id") ON DELETE CASCADE;
CREATE INDEX IF NOT EXISTS session_custom_host_idx ON "session" ("customHost")
  WHERE "customHost" IS NOT NULL;
CREATE INDEX IF NOT EXISTS session_parent_idx ON "session" ("parentSessionId")
  WHERE "parentSessionId" IS NOT NULL;

-- Only the code's SHA-256 is stored; the code itself travels once, in the redirect.
CREATE TABLE IF NOT EXISTS custom_host_codes (
  code_hash text PRIMARY KEY,
  session_id text NOT NULL REFERENCES "session" ("id") ON DELETE CASCADE,
  tenant_id text NOT NULL,
  host text NOT NULL,
  code_challenge text NOT NULL,
  expires_at timestamptz NOT NULL,
  used_at timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS custom_host_codes_expires_idx ON custom_host_codes (expires_at);
