-- identity: sign-in for the desktop app through the system browser (backlog 3D.4, ADR 0013).
-- The signed-in browser mints a one-time code (60 s, single use) bound to its session, the
-- app's PKCE challenge and the app's state; the app exchanges it for a session of its own.
-- Only SHA-256 hashes of the code and the state are stored. The code dies with the browser
-- session that minted it (cascade). Global like the rest of identity's tables; enforced in code
-- (desktop-sign-in.ts). `tenant_id` is the academy active in the browser when the code was
-- minted (from AuthData, never from the request); membership is re-checked at the exchange.
-- `signed_in_at` is when the browser actually signed in (the oldest session of its chain): the
-- app's session takes it as its age, so an academy's session lifetime is not restarted.
-- `custom_host` is the custom domain the browser session belongs to, if any: the app's session
-- carries it and ends when the academy removes that domain.
CREATE TABLE IF NOT EXISTS desktop_sign_in_codes (
  code_hash text PRIMARY KEY,
  session_id text NOT NULL REFERENCES "session" ("id") ON DELETE CASCADE,
  tenant_id text NULL,
  state_hash text NOT NULL,
  code_challenge text NOT NULL,
  signed_in_at timestamptz NOT NULL,
  custom_host text NULL,
  expires_at timestamptz NOT NULL,
  used_at timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS desktop_sign_in_codes_expires_idx ON desktop_sign_in_codes (expires_at);

-- Which of our apps a session belongs to, recorded when it is created: 'desktop' (the session
-- the exchange creates) or 'mobile' (a sign-in from the phone app). NULL = a browser. Read from
-- the row, never from how a request presents its credential: an app's session must not mint
-- another app's session, whatever header carries its token.
ALTER TABLE "session" ADD COLUMN IF NOT EXISTS "client" text NULL;
-- Sessions that already exist: the phone app's are known by its user agent.
UPDATE "session" SET "client" = 'mobile'
WHERE "client" IS NULL AND "userAgent" ~* '(Expo|okhttp|CFNetwork|Academorix/)';
CREATE INDEX IF NOT EXISTS session_client_idx ON "session" ("client") WHERE "client" IS NOT NULL;
