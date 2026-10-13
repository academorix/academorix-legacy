-- commerce: the ONE double-entry ledger, invoices, orders, refunds, wallet credit, returns,
-- disputes, resolution cases, discounts, instalment plans, saved cards, Stripe payment intents.
-- Money is integer minor units (bigint). No balance is ever stored: every balance is a SUM over
-- ledger_entries. Tenant isolation: RLS ENABLE + FORCE on every tenant-owned table
-- (template: @academorix/db tenantTableSql); the ledger is append-only by trigger.

CREATE EXTENSION IF NOT EXISTS ltree;

-- ─── global by design (ids only, no tenant data) ───────────────────────────────────────────────

-- Tenants this service has seen a write for; the crons (dunning, credit expiry, outbox relay)
-- iterate it and then enter each tenant with withTenant. Holds nothing but the id.
CREATE TABLE known_tenants (
  tenant_id     uuid PRIMARY KEY,
  root_path     ltree NULL,                      -- the tenant's root label (audit scope for tenant-wide facts)
  first_seen_at timestamptz NOT NULL
);

-- Stripe webhook events, deduplicated on the provider's event id BEFORE the tenant is known.
-- Only the id, type and outcome are kept (no payload, no card data).
CREATE TABLE stripe_events (
  event_id     text PRIMARY KEY,                 -- evt_… from Stripe (idempotency key)
  type         text NOT NULL,                    -- payment_intent.succeeded, charge.dispute.created, …
  tenant_id    uuid NULL,                        -- from the verified event's metadata
  received_at  timestamptz NOT NULL,
  processed_at timestamptz NULL,
  outcome      text NULL                         -- applied | ignored | error:<code>
);

-- Provider object → tenant (pi_…, ch_…, dp_…), so a verified webhook about an object whose
-- event carries no metadata (a dispute) finds its tenant. Ids only.
CREATE TABLE provider_refs (
  provider_ref text PRIMARY KEY,
  tenant_id    uuid NOT NULL,
  kind         text NOT NULL,                    -- payment_intent | refund
  created_at   timestamptz NOT NULL
);

-- ─── durable idempotency + audit outbox ───────────────────────────────────────────────────────

-- Financial writes: one row per (tenant, operation, Idempotency-Key), written in the SAME
-- transaction as the money movement. A replay returns the stored response; a key reused with a
-- different request is refused. Survives cache eviction (the cache keyspace is only a fast path).
CREATE TABLE financial_idempotency (
  tenant_id    uuid NOT NULL,
  op           text NOT NULL,                    -- payWithSplit, issueRefund, …
  key          text NOT NULL,                    -- the client's Idempotency-Key
  request_hash text NOT NULL,                    -- sha256 of the canonical request
  response     jsonb NOT NULL,                   -- the first successful response
  created_at   timestamptz NOT NULL,
  PRIMARY KEY (tenant_id, op, key)
);
CREATE INDEX IF NOT EXISTS financial_idempotency_tenant_idx ON financial_idempotency (tenant_id);
ALTER TABLE financial_idempotency ENABLE ROW LEVEL SECURITY;
ALTER TABLE financial_idempotency FORCE ROW LEVEL SECURITY;
CREATE POLICY financial_idempotency_tenant_isolation ON financial_idempotency
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY financial_idempotency_migration_bypass ON financial_idempotency
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- Transactional outbox: audit.recorded messages and this service's domain events, staged in the
-- write's own transaction, published after commit, and relayed by a cron if the process died in
-- between (at-least-once; audit and every subscriber dedupe on dedupeKey).
CREATE TABLE outbox (
  id           uuid PRIMARY KEY,
  tenant_id    uuid NOT NULL,
  topic        text NOT NULL,                    -- audit-recorded | invoice-changed | refund-changed | wallet-credited
  message      jsonb NOT NULL,
  created_at   timestamptz NOT NULL,
  published_at timestamptz NULL
);
CREATE INDEX outbox_pending_idx ON outbox (tenant_id, created_at) WHERE published_at IS NULL;
CREATE INDEX IF NOT EXISTS outbox_tenant_idx ON outbox (tenant_id);
ALTER TABLE outbox ENABLE ROW LEVEL SECURITY;
ALTER TABLE outbox FORCE ROW LEVEL SECURITY;
CREATE POLICY outbox_tenant_isolation ON outbox
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY outbox_migration_bypass ON outbox
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- ─── ledger (append-only) ────────────────────────────────────────────────────────────────────

CREATE TABLE ledger_transactions (
  id              uuid PRIMARY KEY,              -- ltx_…
  tenant_id       uuid NOT NULL,
  kind            text NOT NULL,                 -- LedgerTxnKind
  memo            text NOT NULL,
  at              timestamptz NOT NULL,
  currency        text NOT NULL,                 -- one currency per transaction
  invoice_id      uuid NULL,                     -- the business record the money moved for
  order_id        uuid NULL,
  refund_id       uuid NULL,
  grant_id        uuid NULL,
  expense_id      uuid NULL,
  pay_run_id      uuid NULL,
  cost_centre     text NULL,                     -- branch scope path for per-branch P&L
  actor_user_id   uuid NULL,                     -- staff for manual postings; null = system
  idempotency_key text NOT NULL,                 -- posting key: a second post with it is a no-op
  CONSTRAINT ledger_transactions_idem UNIQUE (tenant_id, idempotency_key)
);
CREATE INDEX ledger_transactions_invoice_idx ON ledger_transactions (tenant_id, invoice_id) WHERE invoice_id IS NOT NULL;
CREATE INDEX ledger_transactions_order_idx ON ledger_transactions (tenant_id, order_id) WHERE order_id IS NOT NULL;
CREATE INDEX ledger_transactions_at_idx ON ledger_transactions (tenant_id, at);
CREATE INDEX IF NOT EXISTS ledger_transactions_tenant_idx ON ledger_transactions (tenant_id);
ALTER TABLE ledger_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE ledger_transactions FORCE ROW LEVEL SECURITY;
CREATE POLICY ledger_transactions_tenant_isolation ON ledger_transactions
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY ledger_transactions_migration_bypass ON ledger_transactions
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
CREATE OR REPLACE FUNCTION ledger_transactions_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'ledger_transactions is append-only'; END $$;
CREATE TRIGGER ledger_transactions_no_update BEFORE UPDATE OR DELETE ON ledger_transactions FOR EACH ROW EXECUTE FUNCTION ledger_transactions_append_only();
CREATE TRIGGER ledger_transactions_no_truncate BEFORE TRUNCATE ON ledger_transactions FOR EACH STATEMENT EXECUTE FUNCTION ledger_transactions_append_only();

CREATE TABLE ledger_entries (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tenant_id    uuid NOT NULL,
  txn_id       uuid NOT NULL REFERENCES ledger_transactions (id),
  account      text NOT NULL,                    -- LedgerAccount (wallet:usr_…, receivable:usr_…, cash, revenue, …)
  amount_minor bigint NOT NULL CHECK (amount_minor <> 0), -- debit > 0, credit < 0
  currency     text NOT NULL
);
CREATE INDEX ledger_entries_txn_idx ON ledger_entries (txn_id);
CREATE INDEX ledger_entries_account_idx ON ledger_entries (tenant_id, account);
CREATE INDEX IF NOT EXISTS ledger_entries_tenant_idx ON ledger_entries (tenant_id);
ALTER TABLE ledger_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE ledger_entries FORCE ROW LEVEL SECURITY;
CREATE POLICY ledger_entries_tenant_isolation ON ledger_entries
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY ledger_entries_migration_bypass ON ledger_entries
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
CREATE OR REPLACE FUNCTION ledger_entries_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'ledger_entries is append-only'; END $$;
CREATE TRIGGER ledger_entries_no_update BEFORE UPDATE OR DELETE ON ledger_entries FOR EACH ROW EXECUTE FUNCTION ledger_entries_append_only();
CREATE TRIGGER ledger_entries_no_truncate BEFORE TRUNCATE ON ledger_entries FOR EACH STATEMENT EXECUTE FUNCTION ledger_entries_append_only();

-- Every transaction balances: checked at COMMIT (deferred), so the entries of one transaction
-- are inserted first and verified together. A transaction needs ≥ 2 entries, one currency, Σ = 0.
CREATE OR REPLACE FUNCTION ledger_assert_balanced() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE s bigint; n int; c int; tc text;
BEGIN
  SELECT COALESCE(SUM(amount_minor), 0), COUNT(*), COUNT(DISTINCT currency)
    INTO s, n, c FROM ledger_entries WHERE txn_id = NEW.txn_id;
  SELECT currency INTO tc FROM ledger_transactions WHERE id = NEW.txn_id;
  IF n < 2 THEN RAISE EXCEPTION 'ledger transaction % needs at least two entries', NEW.txn_id; END IF;
  IF c <> 1 OR NEW.currency <> tc THEN RAISE EXCEPTION 'ledger transaction % mixes currencies', NEW.txn_id; END IF;
  IF s <> 0 THEN RAISE EXCEPTION 'ledger transaction % is unbalanced (off by %)', NEW.txn_id, s; END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER ledger_entries_balanced AFTER INSERT ON ledger_entries
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION ledger_assert_balanced();

-- Which wallet-credit lots a wallet debit (or an expiry) consumed — FIFO by expiry.
CREATE TABLE credit_allocations (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tenant_id    uuid NOT NULL,
  txn_id       uuid NOT NULL REFERENCES ledger_transactions (id),
  grant_id     uuid NOT NULL,
  amount_minor bigint NOT NULL CHECK (amount_minor > 0)
);
CREATE INDEX credit_allocations_grant_idx ON credit_allocations (tenant_id, grant_id);
CREATE INDEX IF NOT EXISTS credit_allocations_tenant_idx ON credit_allocations (tenant_id);
ALTER TABLE credit_allocations ENABLE ROW LEVEL SECURITY;
ALTER TABLE credit_allocations FORCE ROW LEVEL SECURITY;
CREATE POLICY credit_allocations_tenant_isolation ON credit_allocations
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY credit_allocations_migration_bypass ON credit_allocations
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
CREATE OR REPLACE FUNCTION credit_allocations_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'credit_allocations is append-only'; END $$;
CREATE TRIGGER credit_allocations_no_update BEFORE UPDATE OR DELETE ON credit_allocations FOR EACH ROW EXECUTE FUNCTION credit_allocations_append_only();
CREATE TRIGGER credit_allocations_no_truncate BEFORE TRUNCATE ON credit_allocations FOR EACH STATEMENT EXECUTE FUNCTION credit_allocations_append_only();

-- ─── settings, numbering, catalogue ──────────────────────────────────────────────────────────

CREATE TABLE commerce_settings (
  tenant_id  uuid PRIMARY KEY,
  settings   jsonb NOT NULL,                     -- refund threshold, sibling rule, dunning, freeze, …
  updated_at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS commerce_settings_tenant_idx ON commerce_settings (tenant_id);
ALTER TABLE commerce_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE commerce_settings FORCE ROW LEVEL SECURITY;
CREATE POLICY commerce_settings_tenant_isolation ON commerce_settings
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY commerce_settings_migration_bypass ON commerce_settings
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- Gapless per-tenant document numbers (invoice, credit note, order, case), taken inside the
-- write's transaction (row lock), so a rolled-back write does not burn a number.
CREATE TABLE counters (
  tenant_id uuid NOT NULL,
  kind      text NOT NULL,                       -- invoice | credit_note | order | case
  next      bigint NOT NULL,
  PRIMARY KEY (tenant_id, kind)
);
CREATE INDEX IF NOT EXISTS counters_tenant_idx ON counters (tenant_id);
ALTER TABLE counters ENABLE ROW LEVEL SECURITY;
ALTER TABLE counters FORCE ROW LEVEL SECURITY;
CREATE POLICY counters_tenant_isolation ON counters
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY counters_migration_bypass ON counters
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

CREATE TABLE products (
  id                 uuid PRIMARY KEY,           -- prd_…
  tenant_id          uuid NOT NULL,
  kind               text NOT NULL,              -- membership | session_pack | camp | event | kit
  name               text NOT NULL,
  description        text NOT NULL,
  price_minor        bigint NOT NULL,
  currency           text NOT NULL,
  return_window_days integer NULL,               -- kit: days after hand-over; null = not returnable
  variants           text[] NOT NULL,            -- sizes etc.
  sessions           integer NULL,               -- session packs
  active             boolean NOT NULL,
  created_at         timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS products_tenant_idx ON products (tenant_id);
ALTER TABLE products ENABLE ROW LEVEL SECURITY;
ALTER TABLE products FORCE ROW LEVEL SECURITY;
CREATE POLICY products_tenant_isolation ON products
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY products_migration_bypass ON products
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- Membership plans (pln_…): the price list people's registration flows pick from.
CREATE TABLE membership_plans (
  id          uuid PRIMARY KEY,                  -- pln_…
  tenant_id   uuid NOT NULL,
  name        text NOT NULL,
  cadence     text NOT NULL,                     -- monthly | termly | annual
  price_minor bigint NOT NULL,                   -- per period, before VAT
  currency    text NOT NULL,
  team_id     uuid NULL,
  description text NOT NULL,
  active      boolean NOT NULL,
  created_at  timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS membership_plans_tenant_idx ON membership_plans (tenant_id);
ALTER TABLE membership_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE membership_plans FORCE ROW LEVEL SECURITY;
CREATE POLICY membership_plans_tenant_isolation ON membership_plans
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY membership_plans_migration_bypass ON membership_plans
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- ─── memberships + invoices (scoped: they belong to a branch / org node) ─────────────────────

CREATE TABLE memberships (
  id                   uuid PRIMARY KEY,         -- mem_…
  tenant_id            uuid NOT NULL,
  scope_id             uuid NOT NULL,            -- the node the athlete trains in (decides the invoicing entity)
  scope_path           ltree NOT NULL,
  athlete_id           uuid NOT NULL,
  payer_user_id        uuid NOT NULL,            -- one payer per membership
  plan_name            text NOT NULL,
  price_minor          bigint NOT NULL,          -- per period, before VAT
  currency             text NOT NULL,
  cadence              text NOT NULL,            -- monthly | termly | annual
  status               text NOT NULL,            -- active | past_due | paused | cancelled
  current_period_start date NOT NULL,
  current_period_end   date NOT NULL,
  next_bill_on         date NULL,
  sibling_discount_bps integer NOT NULL,
  source_key           text NOT NULL,            -- dedupe: the event that created it
  created_at           timestamptz NOT NULL,
  updated_at           timestamptz NOT NULL,
  CONSTRAINT memberships_source_key UNIQUE (tenant_id, source_key)
);
CREATE INDEX IF NOT EXISTS memberships_tenant_idx ON memberships (tenant_id);
CREATE INDEX IF NOT EXISTS memberships_scope_path_gist ON memberships USING GIST (scope_path);
ALTER TABLE memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE memberships FORCE ROW LEVEL SECURITY;
CREATE POLICY memberships_tenant_isolation ON memberships
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY memberships_migration_bypass ON memberships
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

CREATE TABLE invoices (
  id            uuid PRIMARY KEY,                -- inv_…
  tenant_id     uuid NOT NULL,
  scope_id      uuid NOT NULL,
  scope_path    ltree NOT NULL,
  number        text NOT NULL,
  payer_user_id uuid NOT NULL,
  athlete_id    uuid NULL,
  membership_id uuid NULL,
  order_id      uuid NULL,
  status        text NOT NULL,                   -- issued | partially_paid | paid | overdue | void (amounts due are derived)
  currency      text NOT NULL,
  lines         jsonb NOT NULL,                  -- [{description, quantity, unitMinor, discountMinor, netMinor, taxMinor}]
  subtotal_minor bigint NOT NULL,
  discount_minor bigint NOT NULL,
  tax_minor     bigint NOT NULL,
  total_minor   bigint NOT NULL,
  rate_bps      integer NOT NULL,                -- VAT rate of the issuing entity's regime
  entity_id     uuid NULL,                       -- the business entity that issued it
  issued_on     date NOT NULL,
  due_on        date NOT NULL,
  paid_on       date NULL,
  zatca         jsonb NULL,                      -- ZatcaInvoiceData (KSA entities)
  created_at    timestamptz NOT NULL,
  updated_at    timestamptz NOT NULL,
  CONSTRAINT invoices_number_key UNIQUE (tenant_id, number)
);
CREATE INDEX invoices_payer_idx ON invoices (tenant_id, payer_user_id);
CREATE INDEX invoices_open_idx ON invoices (tenant_id, due_on) WHERE status IN ('issued', 'partially_paid', 'overdue');
CREATE INDEX IF NOT EXISTS invoices_tenant_idx ON invoices (tenant_id);
CREATE INDEX IF NOT EXISTS invoices_scope_path_gist ON invoices USING GIST (scope_path);
ALTER TABLE invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE invoices FORCE ROW LEVEL SECURITY;
CREATE POLICY invoices_tenant_isolation ON invoices
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY invoices_migration_bypass ON invoices
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

CREATE TABLE orders (
  id            uuid PRIMARY KEY,                -- ord_…
  tenant_id     uuid NOT NULL,
  scope_id      uuid NOT NULL,
  scope_path    ltree NOT NULL,
  number        text NOT NULL,
  payer_user_id uuid NOT NULL,
  status        text NOT NULL,                   -- the Order state machine (@academorix/domain)
  currency      text NOT NULL,
  lines         jsonb NOT NULL,                  -- OrderLine[] (ids, product, athlete, unit, discount, net, tax)
  subtotal_minor bigint NOT NULL,
  discount_minor bigint NOT NULL,
  tax_minor     bigint NOT NULL,
  total_minor   bigint NOT NULL,
  discount_ids  text[] NOT NULL,
  promo_code    text NULL,
  invoice_id    uuid NULL,
  history       jsonb NOT NULL,                  -- OrderStatusChange[]
  created_by    uuid NOT NULL,
  created_at    timestamptz NOT NULL,
  updated_at    timestamptz NOT NULL,
  paid_on       date NULL,
  fulfilled_on  date NULL,
  external_ref  text NULL,                       -- what raised it outside commerce ("booking:fbk_…")
  CONSTRAINT orders_number_key UNIQUE (tenant_id, number)
);
CREATE UNIQUE INDEX orders_external_ref_idx ON orders (tenant_id, external_ref) WHERE external_ref IS NOT NULL;
CREATE INDEX orders_payer_idx ON orders (tenant_id, payer_user_id);
CREATE INDEX IF NOT EXISTS orders_tenant_idx ON orders (tenant_id);
CREATE INDEX IF NOT EXISTS orders_scope_path_gist ON orders USING GIST (scope_path);
ALTER TABLE orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE orders FORCE ROW LEVEL SECURITY;
CREATE POLICY orders_tenant_isolation ON orders
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY orders_migration_bypass ON orders
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- ─── refunds, credit notes, wallet credit ────────────────────────────────────────────────────

CREATE TABLE refunds (
  id                   uuid PRIMARY KEY,         -- rfd_…
  tenant_id            uuid NOT NULL,
  order_id             uuid NULL,
  invoice_id           uuid NULL,
  return_id            uuid NULL,
  payer_user_id        uuid NOT NULL,
  amount_minor         bigint NOT NULL CHECK (amount_minor > 0),
  currency             text NOT NULL,
  destination          text NOT NULL,            -- card | wallet
  reason               text NOT NULL,
  note                 text NOT NULL,
  status               text NOT NULL,            -- pending_approval | processed | rejected
  requested_by_user_id uuid NOT NULL,
  requested_by         text NOT NULL,            -- family | staff
  requested_at         timestamptz NOT NULL,
  decided_by_user_id   uuid NULL,                -- four eyes: never the staff requester
  decided_at           timestamptz NULL,
  decision_note        text NULL,
  processed_at         timestamptz NULL,
  credit_note_id       uuid NULL,
  provider_ref         text NULL                 -- Stripe refund re_… (card refunds)
);
CREATE INDEX refunds_order_idx ON refunds (tenant_id, order_id);
CREATE INDEX refunds_invoice_idx ON refunds (tenant_id, invoice_id);
CREATE INDEX IF NOT EXISTS refunds_tenant_idx ON refunds (tenant_id);
ALTER TABLE refunds ENABLE ROW LEVEL SECURITY;
ALTER TABLE refunds FORCE ROW LEVEL SECURITY;
CREATE POLICY refunds_tenant_isolation ON refunds
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY refunds_migration_bypass ON refunds
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

CREATE TABLE credit_notes (
  id               uuid PRIMARY KEY,             -- crn_…
  tenant_id        uuid NOT NULL,
  number           text NOT NULL,
  invoice_id       uuid NOT NULL,
  refund_id        uuid NOT NULL,
  issued_on        date NOT NULL,
  reason           text NOT NULL,
  net_minor        bigint NOT NULL,
  tax_minor        bigint NOT NULL,
  total_minor      bigint NOT NULL,
  currency         text NOT NULL,
  issuer_entity_id uuid NULL,
  zatca            jsonb NULL,                   -- ZATCA 381 credit note data (KSA)
  CONSTRAINT credit_notes_number_key UNIQUE (tenant_id, number)
);
CREATE INDEX IF NOT EXISTS credit_notes_tenant_idx ON credit_notes (tenant_id);
ALTER TABLE credit_notes ENABLE ROW LEVEL SECURITY;
ALTER TABLE credit_notes FORCE ROW LEVEL SECURITY;
CREATE POLICY credit_notes_tenant_isolation ON credit_notes
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY credit_notes_migration_bypass ON credit_notes
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- A lot of wallet credit. The amount lives in the ledger; this carries where it came from and
-- when it expires. What is left is derived from credit_allocations.
CREATE TABLE credit_grants (
  id            uuid PRIMARY KEY,                -- wcg_…
  tenant_id     uuid NOT NULL,
  payer_user_id uuid NOT NULL,
  source        text NOT NULL,                   -- refund | make_up | promo | manual_adjustment
  amount_minor  bigint NOT NULL CHECK (amount_minor > 0),
  currency      text NOT NULL,
  granted_at    timestamptz NOT NULL,
  expires_on    date NULL,                       -- last usable day; null = never
  reason        text NOT NULL,
  granted_by    uuid NULL
);
CREATE INDEX credit_grants_payer_idx ON credit_grants (tenant_id, payer_user_id);
CREATE INDEX IF NOT EXISTS credit_grants_tenant_idx ON credit_grants (tenant_id);
ALTER TABLE credit_grants ENABLE ROW LEVEL SECURITY;
ALTER TABLE credit_grants FORCE ROW LEVEL SECURITY;
CREATE POLICY credit_grants_tenant_isolation ON credit_grants
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY credit_grants_migration_bypass ON credit_grants
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- ─── returns, disputes, cases ────────────────────────────────────────────────────────────────

CREATE TABLE returns (
  id               uuid PRIMARY KEY,             -- rtn_…
  tenant_id        uuid NOT NULL,
  order_id         uuid NOT NULL,
  line_id          text NOT NULL,
  payer_user_id    uuid NOT NULL,
  item_name        text NOT NULL,
  quantity         integer NOT NULL,
  reason           text NOT NULL,
  resolution       text NOT NULL,                -- refund | exchange
  exchange_variant text NULL,
  note             text NOT NULL,
  status           text NOT NULL,
  requested_at     timestamptz NOT NULL,
  window_ends_on   date NOT NULL,
  history          jsonb NOT NULL,
  refund_id        uuid NULL
);
CREATE INDEX IF NOT EXISTS returns_tenant_idx ON returns (tenant_id);
ALTER TABLE returns ENABLE ROW LEVEL SECURITY;
ALTER TABLE returns FORCE ROW LEVEL SECURITY;
CREATE POLICY returns_tenant_isolation ON returns
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY returns_migration_bypass ON returns
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

CREATE TABLE disputes (
  id              uuid PRIMARY KEY,              -- dsp_…
  tenant_id       uuid NOT NULL,
  provider_ref    text NOT NULL,                 -- Stripe dp_…
  order_id        uuid NULL,
  invoice_id      uuid NULL,
  payer_user_id   uuid NOT NULL,
  amount_minor    bigint NOT NULL,
  currency        text NOT NULL,
  reason          text NOT NULL,
  status          text NOT NULL,
  opened_at       timestamptz NOT NULL,
  evidence_due_by timestamptz NOT NULL,
  evidence        jsonb NOT NULL,                -- DisputeEvidence[] (names only; files via platform files later)
  submitted_at    timestamptz NULL,
  closed_at       timestamptz NULL,
  CONSTRAINT disputes_provider_key UNIQUE (tenant_id, provider_ref)
);
CREATE INDEX IF NOT EXISTS disputes_tenant_idx ON disputes (tenant_id);
ALTER TABLE disputes ENABLE ROW LEVEL SECURITY;
ALTER TABLE disputes FORCE ROW LEVEL SECURITY;
CREATE POLICY disputes_tenant_isolation ON disputes
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY disputes_migration_bypass ON disputes
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

CREATE TABLE cases (
  id               uuid PRIMARY KEY,             -- cas_…
  tenant_id        uuid NOT NULL,
  number           text NOT NULL,
  payer_user_id    uuid NOT NULL,
  athlete_id       uuid NULL,
  order_id         uuid NULL,
  category         text NOT NULL,
  priority         text NOT NULL,
  subject          text NOT NULL,
  description      text NOT NULL,
  status           text NOT NULL,
  opened_at        timestamptz NOT NULL,
  sla_due_at       timestamptz NOT NULL,
  assignee_user_id uuid NULL,
  notes            jsonb NOT NULL,               -- CaseNote[]; internal ones never reach the family
  outcome          jsonb NULL,
  resolved_at      timestamptz NULL,
  CONSTRAINT cases_number_key UNIQUE (tenant_id, number)
);
CREATE INDEX IF NOT EXISTS cases_tenant_idx ON cases (tenant_id);
ALTER TABLE cases ENABLE ROW LEVEL SECURITY;
ALTER TABLE cases FORCE ROW LEVEL SECURITY;
CREATE POLICY cases_tenant_isolation ON cases
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY cases_migration_bypass ON cases
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- ─── discounts, instalment plans, saved cards, payment intents ───────────────────────────────

CREATE TABLE discounts (
  id                 uuid PRIMARY KEY,           -- dsc_…
  tenant_id          uuid NOT NULL,
  name               text NOT NULL,
  code               text NULL,                  -- upper-case promo code; null = staff-applied
  kind               text NOT NULL,              -- percent (bps) | fixed (minor)
  value              integer NOT NULL,
  currency           text NULL,
  applies_to         text[] NOT NULL,
  valid_from         date NULL,
  valid_until        date NULL,
  max_redemptions    integer NULL,
  per_payer_limit    integer NULL,
  min_subtotal_minor bigint NOT NULL,
  active             boolean NOT NULL,
  created_at         timestamptz NOT NULL
);
CREATE UNIQUE INDEX discounts_code_idx ON discounts (tenant_id, code) WHERE code IS NOT NULL;
CREATE INDEX IF NOT EXISTS discounts_tenant_idx ON discounts (tenant_id);
ALTER TABLE discounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE discounts FORCE ROW LEVEL SECURITY;
CREATE POLICY discounts_tenant_isolation ON discounts
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY discounts_migration_bypass ON discounts
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

CREATE TABLE discount_redemptions (
  id            uuid PRIMARY KEY,
  tenant_id     uuid NOT NULL,
  discount_id   uuid NOT NULL,
  payer_user_id uuid NOT NULL,
  order_id      uuid NOT NULL,
  at            timestamptz NOT NULL
);
CREATE INDEX discount_redemptions_idx ON discount_redemptions (tenant_id, discount_id);
CREATE INDEX IF NOT EXISTS discount_redemptions_tenant_idx ON discount_redemptions (tenant_id);
ALTER TABLE discount_redemptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE discount_redemptions FORCE ROW LEVEL SECURITY;
CREATE POLICY discount_redemptions_tenant_isolation ON discount_redemptions
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY discount_redemptions_migration_bypass ON discount_redemptions
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

CREATE TABLE payment_plans (
  id                uuid PRIMARY KEY,            -- ipl_…
  tenant_id         uuid NOT NULL,
  payer_user_id     uuid NOT NULL,
  invoice_id        uuid NULL,
  order_id          uuid NULL,
  description       text NOT NULL,
  total_minor       bigint NOT NULL,
  currency          text NOT NULL,
  instalments       jsonb NOT NULL,              -- Instalment[] (amounts sum exactly to the total)
  autopay           boolean NOT NULL,
  payment_method_id uuid NULL,
  status            text NOT NULL,
  created_at        timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS payment_plans_tenant_idx ON payment_plans (tenant_id);
ALTER TABLE payment_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE payment_plans FORCE ROW LEVEL SECURITY;
CREATE POLICY payment_plans_tenant_isolation ON payment_plans
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY payment_plans_migration_bypass ON payment_plans
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- Saved cards: ONLY brand, last 4, expiry and the provider's reference (Stripe pm_…).
-- Card numbers / CVCs never reach us (the device's SetupIntent sheet talks to Stripe).
CREATE TABLE payment_methods (
  id           uuid PRIMARY KEY,                 -- pmt_…
  tenant_id    uuid NOT NULL,
  user_id      uuid NOT NULL,
  provider     text NOT NULL,                    -- stripe
  provider_ref text NOT NULL,                    -- pm_…
  brand        text NOT NULL,
  last4        text NULL,
  exp_month    integer NULL,
  exp_year     integer NULL,
  is_default   boolean NOT NULL,
  autopay      boolean NOT NULL,
  added_at     timestamptz NOT NULL,
  removed_at   timestamptz NULL
);
CREATE INDEX payment_methods_user_idx ON payment_methods (tenant_id, user_id) WHERE removed_at IS NULL;
CREATE INDEX IF NOT EXISTS payment_methods_tenant_idx ON payment_methods (tenant_id);
ALTER TABLE payment_methods ENABLE ROW LEVEL SECURITY;
ALTER TABLE payment_methods FORCE ROW LEVEL SECURITY;
CREATE POLICY payment_methods_tenant_isolation ON payment_methods
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY payment_methods_migration_bypass ON payment_methods
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

CREATE TABLE payment_intents (
  id                uuid PRIMARY KEY,            -- pit_…
  tenant_id         uuid NOT NULL,
  invoice_id        uuid NOT NULL,
  payer_user_id     uuid NOT NULL,
  provider_ref      text NOT NULL,               -- pi_…
  client_secret     text NULL,                   -- handed to the payer's device once; not logged
  amount_minor      bigint NOT NULL,
  currency          text NOT NULL,
  status            text NOT NULL,               -- requires_confirmation | processing | succeeded | failed | canceled
  payment_method_id uuid NULL,
  created_at        timestamptz NOT NULL,
  updated_at        timestamptz NOT NULL,
  CONSTRAINT payment_intents_provider_key UNIQUE (provider_ref)
);
CREATE INDEX payment_intents_invoice_idx ON payment_intents (tenant_id, invoice_id);
CREATE INDEX IF NOT EXISTS payment_intents_tenant_idx ON payment_intents (tenant_id);
ALTER TABLE payment_intents ENABLE ROW LEVEL SECURITY;
ALTER TABLE payment_intents FORCE ROW LEVEL SECURITY;
CREATE POLICY payment_intents_tenant_isolation ON payment_intents
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY payment_intents_migration_bypass ON payment_intents
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- ─── ZATCA + dunning ─────────────────────────────────────────────────────────────────────────

CREATE TABLE zatca_profiles (
  tenant_id  uuid NOT NULL,
  entity_id  uuid NOT NULL,
  profile    jsonb NOT NULL,                     -- ZatcaProfile (address, prefix, onboarding state)
  icv        bigint NOT NULL,                    -- next invoice counter value
  last_hash  text NOT NULL,                      -- previous invoice hash (PIH) chain head
  updated_at timestamptz NOT NULL,
  PRIMARY KEY (tenant_id, entity_id)
);
CREATE INDEX IF NOT EXISTS zatca_profiles_tenant_idx ON zatca_profiles (tenant_id);
ALTER TABLE zatca_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE zatca_profiles FORCE ROW LEVEL SECURITY;
CREATE POLICY zatca_profiles_tenant_isolation ON zatca_profiles
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY zatca_profiles_migration_bypass ON zatca_profiles
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- One row per dunning step taken, so the daily cron never repeats a step.
CREATE TABLE dunning_steps (
  tenant_id  uuid NOT NULL,
  invoice_id uuid NOT NULL,
  action     text NOT NULL,                      -- reminder | retry | final_notice | suspend
  day_offset integer NOT NULL,
  taken_on   date NOT NULL,
  PRIMARY KEY (tenant_id, invoice_id, action, day_offset)
);
CREATE INDEX IF NOT EXISTS dunning_steps_tenant_idx ON dunning_steps (tenant_id);
ALTER TABLE dunning_steps ENABLE ROW LEVEL SECURITY;
ALTER TABLE dunning_steps FORCE ROW LEVEL SECURITY;
CREATE POLICY dunning_steps_tenant_isolation ON dunning_steps
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY dunning_steps_migration_bypass ON dunning_steps
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
