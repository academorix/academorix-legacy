-- Requests to add an app of the Apps store (ACA-2606, board AppsStore F4). Number 77.
--
-- add_on_requests: a staff member who may not manage billing (a coach, front desk, a branch
-- manager) opens an app's install drawer in the console and sends a request instead of adding it;
-- the academy's owners (`settings.billing.manage`) see it in the Apps page's Requests tab and add
-- the app (the request is then `approved`) or decline it. The price is the one the server quoted
-- when the request was sent (the price book's, for the academy's plan then), kept so the owner sees
-- what was asked for; adding it re-reads the price book and never trusts this copy.
--   add_on         the catalogue id (`own_domain`, …)
--   requested_by   usr_… of the staff member (their name is read from identity when listed, never
--                  stored here)
--   plan           the academy's plan when it was sent
--   price_minor    the flat monthly (or yearly) price then, in integer minor units of `currency`
--   unit_minor     the price of each unit past the included ones, when it has one
--   state          pending | approved | declined; one pending request per person and app
--   decided_by     usr_… of the owner who added or declined it
-- Ids, a plan word, integer amounts and times only.
CREATE TABLE add_on_requests (
  tenant_id     uuid NOT NULL,
  id            uuid NOT NULL,
  add_on        text NOT NULL CHECK (add_on ~ '^[a-z][a-z0-9_]{1,40}$'),
  requested_by  text NOT NULL CHECK (requested_by ~ '^usr_[A-Za-z0-9]+$'),
  plan          text NOT NULL CHECK (plan IN ('starter', 'pro', 'business', 'enterprise')),
  currency      text NOT NULL CHECK (currency = 'AED'),
  price_minor   bigint NOT NULL CHECK (price_minor >= 0),
  unit_minor    bigint NULL CHECK (unit_minor IS NULL OR unit_minor > 0),
  state         text NOT NULL DEFAULT 'pending' CHECK (state IN ('pending', 'approved', 'declined')),
  created_at    timestamptz NOT NULL DEFAULT now(),
  decided_by    text NULL CHECK (decided_by IS NULL OR decided_by ~ '^usr_[A-Za-z0-9]+$'),
  decided_at    timestamptz NULL,
  PRIMARY KEY (tenant_id, id),
  CHECK ((state = 'pending') = (decided_at IS NULL))
);
CREATE UNIQUE INDEX add_on_requests_one_pending
  ON add_on_requests (tenant_id, add_on, requested_by) WHERE state = 'pending';
CREATE INDEX add_on_requests_pending ON add_on_requests (tenant_id, created_at DESC)
  WHERE state = 'pending';

ALTER TABLE add_on_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE add_on_requests FORCE ROW LEVEL SECURITY;
CREATE POLICY add_on_requests_tenant_isolation ON add_on_requests
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY add_on_requests_migration_bypass ON add_on_requests
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
