-- identity: Connected assistants (spec 058 E.42 follow-up, ACA-518). An external AI assistant
-- (an MCP client) connects to the billing MCP tools with OAuth 2.1 + PKCE instead of a raw
-- session token. Global like the rest of identity's tables; enforced in code
-- (assistant-connect.ts). Only SHA-256 hashes of codes and tokens are stored.

-- Dynamic client registration (RFC 7591): public clients only, no secret.
CREATE TABLE IF NOT EXISTS assistant_clients (
  client_id text PRIMARY KEY,
  client_name text NOT NULL,
  redirect_uris text[] NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- An authorize request waiting on the person's consent (10 minutes).
CREATE TABLE IF NOT EXISTS assistant_auth_requests (
  request_hash text PRIMARY KEY,
  client_id text NOT NULL REFERENCES assistant_clients (client_id) ON DELETE CASCADE,
  redirect_uri text NOT NULL,
  code_challenge text NOT NULL,
  state text NULL,
  expires_at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS assistant_auth_requests_expires_idx ON assistant_auth_requests (expires_at);

-- One consent: a person, one academy, one assistant. Holds the one-time code until it is
-- exchanged, then the current access + refresh token hashes (rotated on refresh).
CREATE TABLE IF NOT EXISTS assistant_connections (
  id uuid PRIMARY KEY,
  user_id text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  tenant_id text NOT NULL,
  client_id text NOT NULL REFERENCES assistant_clients (client_id) ON DELETE CASCADE,
  client_name text NOT NULL,
  scope text NOT NULL,
  redirect_uri text NOT NULL,
  code_hash text NULL UNIQUE,
  code_challenge text NULL,
  code_expires_at timestamptz NULL,
  access_hash text NULL UNIQUE,
  access_expires_at timestamptz NULL,
  refresh_hash text NULL UNIQUE,
  prev_refresh_hash text NULL,
  refresh_expires_at timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  connected_at timestamptz NULL,
  last_used_at timestamptz NULL,
  revoked_at timestamptz NULL
);
CREATE INDEX IF NOT EXISTS assistant_connections_user_idx ON assistant_connections (user_id, tenant_id);
CREATE INDEX IF NOT EXISTS assistant_connections_prev_refresh_idx ON assistant_connections (prev_refresh_hash)
  WHERE prev_refresh_hash IS NOT NULL;
