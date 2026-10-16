-- Trial activation (launch-campaign metric `trial_activated`, docs/runbooks/marketing-analytics.md):
-- an academy is activated when, within 72 h of its creation, it has >= 10 athletes and >= 1
-- scheduled session (@academorix/domain TRIAL_ACTIVATION). Decided server-side by
-- tenancy/activation.ts from people `athlete-registered` and scheduling `session-changed`.
--
-- trial_activations — one row per self-serve academy, written at `POST /signup/academy`. No row =
-- an academy we provisioned (sales, demo, seed): never activated, nothing sent.
--   trial_started_at    the window's start (the academy's creation).
--   analytics_consent   the founder had granted analytics consent in the console at sign-up.
--                       Only then are ga_client_id / utm_* kept and is GA4 sent anything.
--   ga_client_id        GA4's first-party client id (`<random>.<seconds>`, from the `_ga` cookie):
--                       a pseudonymous browser id, no name / email.
--   requested_plan      the pricing card's plan (starter | pro | business | none).
--   utm_*               first-touch campaign codes, scrubbed like `p.utm()` ([a-z0-9._-], no
--                       7+ digit run; else `[redacted]`).
--   activated_at        when the threshold was crossed; null = not (yet). Set once.
--   hours_to_activate   activated_at − trial_started_at in hours (one decimal).
--   analytics_sent_at   when `trial_activated` went to GA4; null = not sent (no consent / not
--                       configured / not activated).
--
-- trial_activation_signals — the distinct athletes and sessions seen inside the window (the
-- read model the threshold is counted on; a redelivered event inserts nothing).
--
-- Both tenant-owned: RLS ENABLE + FORCE, tenant policy, migration bypass clause.

CREATE TABLE trial_activations (
  tenant_id          uuid PRIMARY KEY,
  trial_started_at   timestamptz NOT NULL,
  analytics_consent  boolean NOT NULL,
  ga_client_id       text NULL,
  requested_plan     text NOT NULL CHECK (requested_plan IN ('starter', 'pro', 'business', 'none')),
  utm_source         text NULL,
  utm_medium         text NULL,
  utm_campaign       text NULL,
  utm_content        text NULL,
  utm_term           text NULL,
  activated_at       timestamptz NULL,
  hours_to_activate  double precision NULL,
  analytics_sent_at  timestamptz NULL
);

CREATE TABLE trial_activation_signals (
  tenant_id    uuid NOT NULL,
  kind         text NOT NULL CHECK (kind IN ('athlete', 'session')),
  ref_id       text NOT NULL,   -- the athlete / session public id
  occurred_at  timestamptz NOT NULL,
  PRIMARY KEY (tenant_id, kind, ref_id)
);

ALTER TABLE trial_activations ENABLE ROW LEVEL SECURITY;
ALTER TABLE trial_activations FORCE ROW LEVEL SECURITY;
CREATE POLICY trial_activations_tenant_isolation ON trial_activations
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY trial_activations_migration_bypass ON trial_activations
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

ALTER TABLE trial_activation_signals ENABLE ROW LEVEL SECURITY;
ALTER TABLE trial_activation_signals FORCE ROW LEVEL SECURITY;
CREATE POLICY trial_activation_signals_tenant_isolation ON trial_activation_signals
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY trial_activation_signals_migration_bypass ON trial_activation_signals
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
