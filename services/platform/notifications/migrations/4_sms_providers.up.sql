-- Spec 048 (marketing) — the SMS port: per-academy provider config, BYO credentials (encrypted),
-- the marketing-consent read model (second consent layer) and per-delivery provider facts.
-- Tenant isolation: RLS ENABLE + FORCE, policy on app.tenant_id (template: @academorix/db tenantTableSql).

-- The academy's provider per channel (sms in Phase 1). No credential here.
CREATE TABLE provider_configs (
  tenant_id     uuid NOT NULL,
  channel       text NOT NULL,                   -- sms
  provider      text NOT NULL,                   -- unifonic | twilio
  account_model text NOT NULL,                   -- managed | byo
  sender        text NOT NULL,                   -- Sender ID / number / Messaging Service SID (public)
  status        text NOT NULL,                   -- unverified | verified | paused
  paused_reason text NULL,                       -- provider error code only (never a credential)
  verified_at   timestamptz NULL,
  version       int NOT NULL,
  updated_by    uuid NULL,
  updated_at    timestamptz NOT NULL,
  PRIMARY KEY (tenant_id, channel)
);

-- INTEGRATION(049): BYO provider credentials until the settings service's `secret` keys
-- (`notifications.providers.sms.credentials`) replace this table. AES-256-GCM under the
-- ProviderCredentialKey keyring; AAD binds the row to (tenant, provider). Write-only.
CREATE TABLE provider_credentials (
  tenant_id  uuid NOT NULL,
  provider   text NOT NULL,
  key_id     text NOT NULL,
  ciphertext text NOT NULL,                      -- base64(nonce ‖ ciphertext ‖ tag); never returned
  set_at     timestamptz NOT NULL,
  set_by     uuid NULL,
  PRIMARY KEY (tenant_id, provider)
);

-- Read model of marketing's consent ledger (marketing.consent-changed): the second consent
-- layer. A marketing intent reaches a channel only when the latest value here is opt_in.
CREATE TABLE marketing_consents (
  tenant_id  uuid NOT NULL,
  user_id    uuid NOT NULL,
  channel    text NOT NULL,
  value      text NOT NULL,                      -- opt_in | opt_out | none
  at         timestamptz NOT NULL,               -- the ledger record's time (newer wins)
  PRIMARY KEY (tenant_id, user_id, channel)
);

-- SMS delivery facts: provider, account model, billable units, and a hash of the number the
-- message went to (inbound STOP → recipient, without storing the number).
ALTER TABLE deliveries ADD COLUMN provider text NULL;
ALTER TABLE deliveries ADD COLUMN account_model text NULL;
ALTER TABLE deliveries ADD COLUMN units int NULL;
ALTER TABLE deliveries ADD COLUMN to_hash text NULL;
CREATE INDEX deliveries_provider_ref_idx ON deliveries (tenant_id, provider_ref) WHERE provider_ref IS NOT NULL;
CREATE INDEX deliveries_to_hash_idx ON deliveries (tenant_id, to_hash) WHERE to_hash IS NOT NULL;

-- provider_configs: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS provider_configs_tenant_idx ON provider_configs (tenant_id);
ALTER TABLE provider_configs ENABLE ROW LEVEL SECURITY;
ALTER TABLE provider_configs FORCE ROW LEVEL SECURITY;
CREATE POLICY provider_configs_tenant_isolation ON provider_configs
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY provider_configs_migration_bypass ON provider_configs
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- provider_credentials: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS provider_credentials_tenant_idx ON provider_credentials (tenant_id);
ALTER TABLE provider_credentials ENABLE ROW LEVEL SECURITY;
ALTER TABLE provider_credentials FORCE ROW LEVEL SECURITY;
CREATE POLICY provider_credentials_tenant_isolation ON provider_credentials
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY provider_credentials_migration_bypass ON provider_credentials
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- marketing_consents: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS marketing_consents_tenant_idx ON marketing_consents (tenant_id);
ALTER TABLE marketing_consents ENABLE ROW LEVEL SECURITY;
ALTER TABLE marketing_consents FORCE ROW LEVEL SECURITY;
CREATE POLICY marketing_consents_tenant_isolation ON marketing_consents
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY marketing_consents_migration_bypass ON marketing_consents
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
