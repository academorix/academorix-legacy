-- Stripe only accepts redirect URIs registered exactly (no wildcards), so every academy returns to
-- one fixed console URL per environment. The public return hop has no AuthData, so where to send
-- the browser next (the academy's own origin + path) is a GLOBAL lookup by the unguessable state
-- nonce, like provider_refs: no tenant id, no account, nothing about the academy but that URL.
-- Short-lived; removed when the round trip completes (connect_oauth_states stays the tenant check).
CREATE TABLE connect_oauth_returns (
  nonce      text PRIMARY KEY,
  return_url text NOT NULL,
  expires_at timestamptz NOT NULL
);
