-- The Meta ad-account connector (ACA-1521, ideas bank B5). An academy connects its OWN Meta ad
-- account so Boost can run an advert there; the academy pays Meta directly. Number 51: the next free
-- one here and on every hub ref at 2026-11-29 (50 is taken by ACA-2625's connect_left_proof).
--
-- meta_ad_connections: one row per academy (the academy has one ad account in use at a time).
--   status            pending (OAuth started) | connected | needs_reconnect | disconnected
--   connection_key    random per connect; part of the token's AES-GCM associated data, so a blob
--                     copied to another row or another academy never opens
--   token_key_id / token_blob / token_expires_at
--                     the long-lived user access token, sealed with the keyring in
--                     secret("MetaAdsTokenEncryptionKey") (AES-256-GCM). Never returned, logged,
--                     audited or put in a URL; purged on disconnect, on Meta's invalid token
--                     answer (code 190) and by tenant erasure.
--   choices           the ad accounts and Facebook pages Meta listed at connect, each with a
--                     random choice id the console sends back (the ids themselves never leave the
--                     server): [{ choice, kind: "account" | "page", id, name, currency?, active? }]
--   ad_account_id / page_id
--                     the chosen ones (backend only: never in a wire, log or audit)
--   ad_account_name / ad_account_currency / page_name
--                     the business names Meta gives them and the account's currency (shown)
--   connected_by / disconnected_by
--                     the members (user ids) who last connected / disconnected it
-- Tenant-owned: RLS ENABLE + FORCE (template: tenantTableSql).
CREATE TABLE meta_ad_connections (
  tenant_id            uuid PRIMARY KEY,
  status               text NOT NULL,
  status_reason        text NULL,
  connection_key       text NOT NULL,
  token_key_id         text NULL,
  token_blob           text NULL,
  token_expires_at     timestamptz NULL,
  choices              jsonb NOT NULL DEFAULT '[]'::jsonb,
  ad_account_id        text NULL,
  ad_account_name      text NULL,
  ad_account_currency  text NULL,
  page_id              text NULL,
  page_name            text NULL,
  connected_by         uuid NULL,
  connected_at         timestamptz NULL,
  disconnected_by      uuid NULL,
  disconnected_at      timestamptz NULL,
  updated_at           timestamptz NOT NULL,
  version              integer NOT NULL DEFAULT 1,
  CONSTRAINT meta_ad_connections_status_check
    CHECK (status IN ('pending', 'connected', 'needs_reconnect', 'disconnected')),
  CONSTRAINT meta_ad_connections_token_check
    CHECK ((token_blob IS NULL) = (token_key_id IS NULL)),
  CONSTRAINT meta_ad_connections_connected_token_check
    CHECK (status <> 'connected' OR token_blob IS NOT NULL),
  CONSTRAINT meta_ad_connections_currency_check
    CHECK (ad_account_currency IS NULL OR ad_account_currency ~ '^[A-Z]{3}$')
);

ALTER TABLE meta_ad_connections ENABLE ROW LEVEL SECURITY;
ALTER TABLE meta_ad_connections FORCE ROW LEVEL SECURITY;
CREATE POLICY meta_ad_connections_tenant_isolation ON meta_ad_connections
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY meta_ad_connections_migration_bypass ON meta_ad_connections
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- meta_ad_oauth_states: GLOBAL by design (the public callback has no academy until the state is
-- found). One row per connect press: the state's SHA-256 (never the state), the academy and member
-- it was made for, the PKCE verifier sealed with the same keyring (associated data = the state hash),
-- a 10-minute end, consumed once (completed_at set atomically). No personal data beyond the member's
-- id. Rows go with the academy on tenant erasure (erasure.ts `globalTables`) and a day after their
-- end (the hourly sweep in meta-ads-core.ts).
CREATE TABLE meta_ad_oauth_states (
  state_hash       text PRIMARY KEY,
  tenant_id        uuid NOT NULL,
  user_id          uuid NOT NULL,
  verifier_key_id  text NOT NULL,
  verifier_blob    text NOT NULL,
  expires_at       timestamptz NOT NULL,
  created_at       timestamptz NOT NULL,
  completed_at     timestamptz NULL,
  outcome          text NULL,
  CONSTRAINT meta_ad_oauth_states_hash_check CHECK (state_hash ~ '^[0-9a-f]{64}$'),
  CONSTRAINT meta_ad_oauth_states_outcome_check
    CHECK (outcome IS NULL OR outcome IN ('connected', 'failed', 'refused'))
);

CREATE INDEX meta_ad_oauth_states_expires ON meta_ad_oauth_states (expires_at);
CREATE INDEX meta_ad_oauth_states_tenant ON meta_ad_oauth_states (tenant_id);
