-- X.71 front desk POS: cashier sessions (tills) and their movements. A till opens with a float,
-- takes cash in / out and desk payments (each payment carries its receipt number), and closes
-- with the counted drawer vs the expected cash; a variance over the threshold waits for a
-- second person (four-eyes). Money in integer minor units.
-- Tenant isolation: RLS ENABLE + FORCE, policy on app.tenant_id (template: @academorix/db tenantTableSql).

CREATE TABLE cashier_sessions (
  id                 uuid PRIMARY KEY,               -- csh_…
  tenant_id          uuid NOT NULL,
  cashier_user_id    uuid NOT NULL,
  cashier_name       text NOT NULL,                  -- staff name (internal)
  status             text NOT NULL,                  -- open | pending_review | closed
  currency           text NOT NULL,
  float_minor        int NOT NULL,                   -- opening float counted into the drawer
  opened_at          timestamptz NOT NULL,
  closed_at          timestamptz NULL,               -- when the count was submitted
  counted_minor      int NULL,
  expected_minor     int NULL,                       -- float + cash in − cash out + cash payments
  variance_minor     int NULL,                       -- counted − expected
  variance_reason    text NULL,
  reviewed_by        uuid NULL,                      -- the second person (never the cashier)
  reviewed_by_name   text NULL,
  reviewed_at        timestamptz NULL,
  review_note        text NULL
);
-- One live till per cashier.
CREATE UNIQUE INDEX cashier_sessions_one_open ON cashier_sessions (tenant_id, cashier_user_id)
  WHERE status = 'open';
CREATE INDEX cashier_sessions_opened_idx ON cashier_sessions (tenant_id, opened_at);

CREATE TABLE till_movements (
  id                 uuid PRIMARY KEY,               -- tmv_…
  tenant_id          uuid NOT NULL,
  session_id         uuid NOT NULL,                  -- csh_…
  kind               text NOT NULL,                  -- cash_in | cash_out | payment
  method             text NULL,                      -- payment: cash | card_terminal
  amount_minor       int NOT NULL,                   -- > 0
  currency           text NOT NULL,
  note               text NULL,                      -- cash in / out reason
  order_id           text NULL,                      -- payment: commerce order (ord_…)
  order_number       text NULL,
  invoice_number     text NULL,
  payer_name         text NULL,                      -- payment: who paid (display name)
  reference          text NULL,                      -- terminal approval code / slip number
  receipt_seq        int NULL,                       -- per-tenant receipt sequence (R-000001)
  at                 timestamptz NOT NULL,
  by_user_id         uuid NOT NULL,
  by_name            text NOT NULL
);
CREATE INDEX till_movements_session_idx ON till_movements (session_id, at);
CREATE UNIQUE INDEX till_movements_receipt_seq ON till_movements (tenant_id, receipt_seq)
  WHERE receipt_seq IS NOT NULL;
-- An order is settled at the desk once.
CREATE UNIQUE INDEX till_movements_order_once ON till_movements (tenant_id, order_id)
  WHERE kind = 'payment';

-- cashier_sessions: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS cashier_sessions_tenant_idx ON cashier_sessions (tenant_id);
ALTER TABLE cashier_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE cashier_sessions FORCE ROW LEVEL SECURITY;
CREATE POLICY cashier_sessions_tenant_isolation ON cashier_sessions
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY cashier_sessions_migration_bypass ON cashier_sessions
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- till_movements: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS till_movements_tenant_idx ON till_movements (tenant_id);
ALTER TABLE till_movements ENABLE ROW LEVEL SECURITY;
ALTER TABLE till_movements FORCE ROW LEVEL SECURITY;
CREATE POLICY till_movements_tenant_isolation ON till_movements
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY till_movements_migration_bypass ON till_movements
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
