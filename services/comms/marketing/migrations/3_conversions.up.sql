-- Campaign conversions (S.30): a signup or a payment by someone a campaign reached, within
-- CONVERSION_WINDOW_DAYS of the send (last touch). One row per source event (an athlete
-- registration or a paid invoice), so a redelivered event never counts twice.
CREATE TABLE campaign_conversions (
  id            uuid PRIMARY KEY,             -- mcv_…
  tenant_id     uuid NOT NULL,
  campaign_id   uuid NOT NULL,
  send_id       uuid NOT NULL,
  channel       text NOT NULL,
  user_id       uuid NOT NULL,
  kind          text NOT NULL,                -- signup | payment
  source_id     text NOT NULL,                -- ath_… (signup) or inv_… (payment)
  amount_minor  integer NULL,                 -- payment only, integer minor units
  currency      text NULL,
  occurred_at   timestamptz NOT NULL,
  created_at    timestamptz NOT NULL,
  UNIQUE (tenant_id, kind, source_id)
);
CREATE INDEX campaign_conversions_campaign_idx ON campaign_conversions (tenant_id, campaign_id);

-- campaign_conversions: RLS (tenantTableSql)
ALTER TABLE campaign_conversions ENABLE ROW LEVEL SECURITY;
ALTER TABLE campaign_conversions FORCE ROW LEVEL SECURITY;
CREATE POLICY campaign_conversions_tenant_isolation ON campaign_conversions
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY campaign_conversions_migration_bypass ON campaign_conversions
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
