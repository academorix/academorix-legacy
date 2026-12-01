-- ACA-2714: the OAuth 2.1 authorization server (services/id/identity/src/modules/identity/actions/oauth/**), behind the
-- flag `ai.oauth` (off in production). Global by design, like the other sign-in tables: a client
-- is not an academy's, and the token endpoint finds a code or a token before it knows a person.
-- Every read by a person filters on their own user id (code-enforced, oauth/store.ts); a grant's
-- academy is the session's at consent, never a client's input.
--
-- Nothing secret is stored in the clear: codes, refresh tokens and client secrets only as SHA-256
-- (base64url); an access token only by its id (jti). No contact address, logo or policy link of a
-- client is kept (DPIA R2).

CREATE TABLE IF NOT EXISTS oauth_clients (
  -- a Client ID Metadata Document's own https address, or `oac_<hex>` for a registered client
  id text PRIMARY KEY,
  kind text NOT NULL CHECK (kind IN ('metadata_document', 'dynamic')),
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 60),
  redirect_uris text[] NOT NULL CHECK (cardinality(redirect_uris) BETWEEN 1 AND 10),
  auth_method text NOT NULL
    CHECK (auth_method IN ('none', 'client_secret_basic', 'client_secret_post')),
  secret_hash text NULL,
  client_uri text NULL,
  software_id text NULL,
  software_version text NULL,
  -- when a metadata document was last fetched (it is fetched again after a day)
  metadata_fetched_at timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_used_at timestamptz NULL,
  CHECK ((auth_method = 'none') = (secret_hash IS NULL)),
  CHECK (kind = 'dynamic' OR auth_method = 'none')
);
CREATE INDEX IF NOT EXISTS oauth_clients_unused_idx ON oauth_clients (kind, last_used_at);

-- The consent: one person, one academy, one client, the scopes they chose, one audience.
CREATE TABLE IF NOT EXISTS oauth_grants (
  id text PRIMARY KEY,
  user_id text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  tenant_id text NOT NULL,
  client_id text NOT NULL REFERENCES oauth_clients ("id") ON DELETE CASCADE,
  scopes text[] NOT NULL CHECK (cardinality(scopes) >= 1),
  resource text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  last_used_at timestamptz NULL,
  revoked_at timestamptz NULL,
  revoked_reason text NULL
);
CREATE INDEX IF NOT EXISTS oauth_grants_user_idx ON oauth_grants (user_id, tenant_id);
CREATE INDEX IF NOT EXISTS oauth_grants_client_idx ON oauth_grants (client_id);

-- Authorization codes: 2 minutes, single use. `family_id` names the tokens the exchange starts, so
-- a second use of the code revokes them (OAuth 2.1 §4.1.3).
CREATE TABLE IF NOT EXISTS oauth_codes (
  code_hash text PRIMARY KEY,
  grant_id text NOT NULL REFERENCES oauth_grants ("id") ON DELETE CASCADE,
  client_id text NOT NULL,
  redirect_uri text NOT NULL,
  code_challenge text NOT NULL,
  resource text NOT NULL,
  scopes text[] NOT NULL,
  family_id text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  used_at timestamptz NULL
);
CREATE INDEX IF NOT EXISTS oauth_codes_expires_idx ON oauth_codes (expires_at);

-- Refresh tokens (id = SHA-256 of the token; rotated on every use) and access tokens (id = jti,
-- 10 minutes). One family per code exchange: a replayed refresh revokes the family.
CREATE TABLE IF NOT EXISTS oauth_tokens (
  id text PRIMARY KEY,
  kind text NOT NULL CHECK (kind IN ('refresh', 'access')),
  grant_id text NOT NULL REFERENCES oauth_grants ("id") ON DELETE CASCADE,
  family_id text NOT NULL,
  client_id text NOT NULL,
  scopes text[] NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  used_at timestamptz NULL,
  revoked_at timestamptz NULL
);
CREATE INDEX IF NOT EXISTS oauth_tokens_family_idx ON oauth_tokens (family_id);
CREATE INDEX IF NOT EXISTS oauth_tokens_grant_idx ON oauth_tokens (grant_id);
CREATE INDEX IF NOT EXISTS oauth_tokens_expires_idx ON oauth_tokens (expires_at);
