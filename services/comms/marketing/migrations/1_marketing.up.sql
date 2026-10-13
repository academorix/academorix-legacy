-- marketing (spec 048, Phase 1): settings, audiences, templates, campaigns, the append-only
-- consent ledger and per recipient × channel sends.
-- Tenant isolation: every table has tenant_id, RLS ENABLE + FORCE and a policy on app.tenant_id
-- (template: @academorix/db tenantTableSql).
-- PII: user ids (recipients), consent evidence (free text, no personal data by UI rule).
-- No message body is stored per recipient (only the campaign's content); no address, number
-- or IP address is stored anywhere here (5.4).

-- INTEGRATION(049): the `marketing.*` settings keys live here until the settings service
-- stores them (049 migration table: "move").
CREATE TABLE marketing_settings (
  tenant_id  uuid PRIMARY KEY,
  "values"   jsonb NOT NULL,                      -- { key: value } for marketing.* keys
  version    int NOT NULL,
  updated_by uuid NULL,
  updated_at timestamptz NOT NULL
);

CREATE TABLE audiences (
  id          uuid PRIMARY KEY,                   -- mau_…
  tenant_id   uuid NOT NULL,
  name        text NOT NULL,
  filters     jsonb NOT NULL,                     -- AudienceFilters (ids and enums only)
  last_count  int NULL,
  created_by  uuid NOT NULL,
  created_at  timestamptz NOT NULL,
  updated_at  timestamptz NOT NULL,
  archived_at timestamptz NULL
);

CREATE TABLE templates (
  id          uuid PRIMARY KEY,                   -- mtp_…
  tenant_id   uuid NOT NULL,
  name        text NOT NULL,
  channels    text[] NOT NULL,
  content     jsonb NOT NULL,                     -- MarketingContent (allow-listed placeholders only)
  updated_by  uuid NOT NULL,
  created_at  timestamptz NOT NULL,
  updated_at  timestamptz NOT NULL,
  archived_at timestamptz NULL
);

CREATE TABLE campaigns (
  id             uuid PRIMARY KEY,                -- mca_…
  tenant_id      uuid NOT NULL,
  name           text NOT NULL,
  kind           text NOT NULL,                   -- bulk | single
  state          text NOT NULL,                   -- draft | scheduled | awaiting_approval | sending | sent | cancelled
  audience_id    uuid NULL,
  audience       jsonb NOT NULL,                  -- the filters used (snapshot of a saved audience)
  audience_label text NOT NULL,
  channels       text[] NOT NULL,
  template_id    uuid NULL,
  content        jsonb NOT NULL,
  schedule       jsonb NULL,                      -- CampaignSchedule
  recipients     int NOT NULL,                    -- at the last evaluation
  next_send_at   timestamptz NULL,                -- the next occurrence (quiet-hours adjusted)
  occurrence     text NULL,                       -- key of the occurrence being / last sent
  created_by     uuid NOT NULL,
  requested_by   uuid NULL,                       -- who asked to send (an approver must differ)
  approved_by    uuid NULL,
  approved_at    timestamptz NULL,
  sent_at        timestamptz NULL,
  cancelled_at   timestamptz NULL,
  created_at     timestamptz NOT NULL,
  updated_at     timestamptz NOT NULL,
  version        int NOT NULL
);
CREATE INDEX campaigns_due_idx ON campaigns (tenant_id, state, next_send_at);

-- The Consent Ledger: append-only (the trigger refuses UPDATE and DELETE). Latest record per
-- (user, channel) wins; an opt-out wins a tie.
CREATE TABLE consent_records (
  id            uuid PRIMARY KEY,                 -- mcn_…
  tenant_id     uuid NOT NULL,
  user_id       uuid NOT NULL,
  channel       text NOT NULL,                    -- email | push | in_app | sms
  value         text NOT NULL,                    -- opt_in | opt_out | pending_double_opt_in
  source        text NOT NULL,                    -- registration | console_staff | mobile_self | keyword | link | import_declared
  text_version  text NULL,
  actor_user_id uuid NULL,
  evidence      text NULL,
  at            timestamptz NOT NULL
);
CREATE INDEX consent_records_user_idx ON consent_records (tenant_id, user_id, channel, at DESC);

CREATE FUNCTION consent_records_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'consent_records is append-only';
END;
$$;
CREATE TRIGGER consent_records_no_update BEFORE UPDATE OR DELETE ON consent_records
  FOR EACH ROW EXECUTE FUNCTION consent_records_append_only();

-- One row per campaign occurrence × recipient × channel: the idempotency unit (2.7).
CREATE TABLE sends (
  id                uuid PRIMARY KEY,             -- msd_…
  tenant_id         uuid NOT NULL,
  campaign_id       uuid NOT NULL,
  occurrence        text NOT NULL,
  user_id           uuid NOT NULL,
  channel           text NOT NULL,
  status            text NOT NULL,                -- queued | handed | sent | delivered | failed | bounced | skipped
  reason            text NULL,                    -- no_consent | blocked | frequency_cap | … (no personal data)
  provider          text NULL,                    -- sms: unifonic | twilio
  account_model     text NULL,                    -- sms: managed | byo
  units             int NULL,                     -- sms segments
  notification_id   uuid NULL,
  unsubscribe_hash  text NULL,                    -- sha256 of the one-click unsubscribe token
  scheduled_at      timestamptz NOT NULL,
  sent_at           timestamptz NULL,
  delivered_at      timestamptz NULL,
  opened_at         timestamptz NULL,
  clicked_at        timestamptz NULL,
  unsubscribed_at   timestamptz NULL,
  created_at        timestamptz NOT NULL,
  updated_at        timestamptz NOT NULL,
  UNIQUE (campaign_id, occurrence, user_id, channel)
);
CREATE INDEX sends_due_idx ON sends (tenant_id, status, scheduled_at);
CREATE INDEX sends_user_idx ON sends (tenant_id, user_id, channel, sent_at);
CREATE INDEX sends_unsubscribe_idx ON sends (unsubscribe_hash) WHERE unsubscribe_hash IS NOT NULL;

-- Tenants this service has seen (the dispatch cron walks them; global by design, no PII):
-- the academy root scope path labels system-made audit events.
CREATE TABLE known_tenants (
  tenant_id     uuid PRIMARY KEY,
  root_path     text NULL,
  first_seen_at timestamptz NOT NULL
);

-- marketing_settings: RLS (tenantTableSql)
ALTER TABLE marketing_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE marketing_settings FORCE ROW LEVEL SECURITY;
CREATE POLICY marketing_settings_tenant_isolation ON marketing_settings
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY marketing_settings_migration_bypass ON marketing_settings
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- audiences: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS audiences_tenant_idx ON audiences (tenant_id);
ALTER TABLE audiences ENABLE ROW LEVEL SECURITY;
ALTER TABLE audiences FORCE ROW LEVEL SECURITY;
CREATE POLICY audiences_tenant_isolation ON audiences
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY audiences_migration_bypass ON audiences
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- templates: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS templates_tenant_idx ON templates (tenant_id);
ALTER TABLE templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE templates FORCE ROW LEVEL SECURITY;
CREATE POLICY templates_tenant_isolation ON templates
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY templates_migration_bypass ON templates
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- campaigns: RLS (tenantTableSql)
ALTER TABLE campaigns ENABLE ROW LEVEL SECURITY;
ALTER TABLE campaigns FORCE ROW LEVEL SECURITY;
CREATE POLICY campaigns_tenant_isolation ON campaigns
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY campaigns_migration_bypass ON campaigns
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- consent_records: RLS (tenantTableSql)
ALTER TABLE consent_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE consent_records FORCE ROW LEVEL SECURITY;
CREATE POLICY consent_records_tenant_isolation ON consent_records
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY consent_records_migration_bypass ON consent_records
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- sends: RLS (tenantTableSql)
ALTER TABLE sends ENABLE ROW LEVEL SECURITY;
ALTER TABLE sends FORCE ROW LEVEL SECURITY;
CREATE POLICY sends_tenant_isolation ON sends
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY sends_migration_bypass ON sends
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
