-- Academorix subscription billing (L.39, BL 2.3): the academy's Stripe Billing customer and
-- subscription on the PLATFORM account. Ids, status and dates only — no card or bank data (the
-- card lives on Stripe; it is changed in Stripe's hosted portal).
--
--   status                  Stripe's subscription status (trialing | active | past_due | unpaid |
--                           canceled | incomplete | incomplete_expired | paused); null before the
--                           first checkout finished. It drives tenant_plans.status (dunning):
--                           active / trialing → active, unpaid / canceled / … → read_only.
--   provider_event_at       `created` of the last subscription event applied — an older event
--                           arriving late never overwrites a newer state.
--   last_payment_failed_at  the last `invoice.payment_failed` (cleared by `invoice.paid`).
--
-- Tenant-owned: RLS ENABLE + FORCE. The webhook resolves the tenant from our own metadata on the
-- verified event and checks the customer against this row.
CREATE TABLE tenant_subscriptions (
  tenant_id              uuid PRIMARY KEY,
  customer_ref           text NOT NULL UNIQUE,      -- cus_…
  subscription_ref       text NULL UNIQUE,          -- sub_…
  item_ref               text NULL,                 -- si_… (the one plan line)
  plan                   text NULL CHECK (plan IN ('starter', 'pro', 'business')),
  billing_interval       text NULL CHECK (billing_interval IN ('month', 'year')),
  status                 text NULL,
  current_period_end     timestamptz NULL,
  cancel_at_period_end   boolean NOT NULL DEFAULT false,
  trial_end              timestamptz NULL,
  last_payment_failed_at timestamptz NULL,
  provider_event_at      timestamptz NULL,
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE tenant_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE tenant_subscriptions FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_subscriptions_tenant_isolation ON tenant_subscriptions
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY tenant_subscriptions_migration_bypass ON tenant_subscriptions
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
