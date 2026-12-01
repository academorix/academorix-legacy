-- Boost (ACA-1521, ideas bank B5): one short guided flow that runs a promotion as a paid advert in
-- the academy's own Meta ad account and/or on its own marketing channels (a campaign the boost makes
-- when approved, so the campaign consent rules hold unchanged). Number 52 (51 is the connector).
--
--   state             draft | submitted | launching | active | paused | ended | failed | cancelled
--                     (domain `BoostState`, `canTransitionBoost`)
--   meta              the paid part, or null: { headline, primaryText, link, area: { latitude,
--                     longitude, radiusKm }, dailyBudgetMinor, currency } (the academy's own words
--                     and a circle around its venue; money in integer minor units of the account's
--                     currency)
--   own_channels / own_content / own_audience
--                     the academy's channels (email, push, in_app, sms), the words (a
--                     MarketingContent: allow-listed fields only) and the audience filters; the
--                     campaign made at approval is `campaign_id`
--   meta_ad_account_id / meta_campaign_id / meta_adset_id / meta_creative_id / meta_ad_id
--                     the ad account the advert was made in and Meta's ids for what the boost made
--                     there (backend only); a boost is only switched on again in that same account
--   spend_minor / impressions / clicks / results_at
--                     Meta's counts, refreshed on read and by the hourly check (no person in them)
--   created_by / submitted_by / approved_by / paused_by
--                     members (user ids); approved_by is never created_by or submitted_by (two-person
--                     rule, enforced by the server and by the CHECK below)
-- Tenant-owned: RLS ENABLE + FORCE (template: tenantTableSql). Deleted by tenant erasure.
CREATE TABLE boosts (
  tenant_id         uuid NOT NULL,
  id                uuid NOT NULL,
  name              text NOT NULL,
  state             text NOT NULL,
  starts_at         timestamptz NOT NULL,
  ends_at           timestamptz NOT NULL,
  meta              jsonb NULL,
  own_channels      text[] NOT NULL DEFAULT '{}'::text[],
  own_content       jsonb NULL,
  own_audience      jsonb NULL,
  campaign_id       uuid NULL,
  meta_ad_account_id text NULL,
  meta_campaign_id  text NULL,
  meta_adset_id     text NULL,
  meta_creative_id  text NULL,
  meta_ad_id        text NULL,
  spend_minor       bigint NOT NULL DEFAULT 0,
  impressions       bigint NOT NULL DEFAULT 0,
  clicks            bigint NOT NULL DEFAULT 0,
  results_at        timestamptz NULL,
  failure_reason    text NULL,
  pause_reason      text NULL,
  created_by        uuid NOT NULL,
  submitted_by      uuid NULL,
  submitted_at      timestamptz NULL,
  approved_by       uuid NULL,
  approved_at       timestamptz NULL,
  launched_at       timestamptz NULL,
  paused_by         uuid NULL,
  paused_at         timestamptz NULL,
  ended_at          timestamptz NULL,
  created_at        timestamptz NOT NULL,
  updated_at        timestamptz NOT NULL,
  version           integer NOT NULL DEFAULT 1,
  PRIMARY KEY (tenant_id, id),
  CONSTRAINT boosts_state_check
    CHECK (state IN ('draft', 'submitted', 'launching', 'active', 'paused', 'ended', 'failed', 'cancelled')),
  CONSTRAINT boosts_dates_check CHECK (ends_at > starts_at),
  CONSTRAINT boosts_channels_check
    CHECK (own_channels <@ ARRAY['email', 'push', 'in_app', 'sms']::text[]),
  CONSTRAINT boosts_parts_check CHECK (meta IS NOT NULL OR cardinality(own_channels) > 0),
  CONSTRAINT boosts_counts_check CHECK (spend_minor >= 0 AND impressions >= 0 AND clicks >= 0),
  CONSTRAINT boosts_pause_reason_check
    CHECK (pause_reason IS NULL OR pause_reason IN ('member', 'switched_off', 'add_on_ended', 'disconnected')),
  CONSTRAINT boosts_two_person_check
    CHECK (approved_by IS NULL OR (approved_by <> created_by AND approved_by IS DISTINCT FROM submitted_by))
);

CREATE INDEX boosts_tenant_state ON boosts (tenant_id, state);
CREATE INDEX boosts_tenant_created ON boosts (tenant_id, created_at DESC, id DESC);

ALTER TABLE boosts ENABLE ROW LEVEL SECURITY;
ALTER TABLE boosts FORCE ROW LEVEL SECURITY;
CREATE POLICY boosts_tenant_isolation ON boosts
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY boosts_migration_bypass ON boosts
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
