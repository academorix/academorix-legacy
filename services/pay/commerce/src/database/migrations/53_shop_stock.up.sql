-- Shop stock per branch (ACA-774, P28 slice 2): how many of each kit product (and size) a branch
-- holds, and the append-only ledger of every movement that changed it (received, adjusted,
-- counted, transferred, later sold / returned by an order). `shop_stock` is the current level, kept
-- in the same transaction as the movement that wrote it; `shop_stock_movements` is the history.
-- Scoped like orders: each row carries the node's scope_id + scope_path, and a staff member sees
-- and moves only the stock of nodes inside their `orders.manage` grants (checked by the API).
-- No personal data: products, sizes, counts, node ids, a short staff note and the staff user id.
--
-- Both tables: RLS ENABLE + FORCE, tenant isolation + migration bypass (as `orders`).

CREATE TABLE shop_stock (
  tenant_id   uuid NOT NULL,
  product_id  uuid NOT NULL REFERENCES products (id) ON DELETE CASCADE,
  variant     text NOT NULL DEFAULT '',          -- '' when the product has no sizes
  scope_id    uuid NOT NULL,                     -- the node (branch) that holds the stock
  scope_path  ltree NOT NULL,
  on_hand     integer NOT NULL DEFAULT 0 CHECK (on_hand >= 0),
  low_at      integer NULL CHECK (low_at IS NULL OR low_at >= 0), -- "running low" at or below this
  version     integer NOT NULL DEFAULT 1,
  created_at  timestamptz NOT NULL,
  updated_at  timestamptz NOT NULL,
  PRIMARY KEY (tenant_id, product_id, variant, scope_id)
);
CREATE INDEX IF NOT EXISTS shop_stock_tenant_idx ON shop_stock (tenant_id);
CREATE INDEX IF NOT EXISTS shop_stock_scope_path_gist ON shop_stock USING GIST (scope_path);
ALTER TABLE shop_stock ENABLE ROW LEVEL SECURITY;
ALTER TABLE shop_stock FORCE ROW LEVEL SECURITY;
CREATE POLICY shop_stock_tenant_isolation ON shop_stock
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY shop_stock_migration_bypass ON shop_stock
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- One row per movement; never updated or deleted by the API (the purge job empties a tenant).
-- `delta` is signed; a count that matches the shelf is kept with delta 0 as the proof it was done.
CREATE TABLE shop_stock_movements (
  id             uuid PRIMARY KEY,               -- ssm_…
  tenant_id      uuid NOT NULL,
  product_id     uuid NOT NULL REFERENCES products (id) ON DELETE CASCADE,
  variant        text NOT NULL DEFAULT '',
  scope_id       uuid NOT NULL,
  scope_path     ltree NOT NULL,
  reason         text NOT NULL CHECK (reason IN
                   ('received', 'adjusted', 'counted', 'transfer_in', 'transfer_out', 'sold', 'returned')),
  delta          integer NOT NULL CHECK (delta <> 0 OR reason = 'counted'),
  on_hand_after  integer NOT NULL CHECK (on_hand_after >= 0),
  transfer_id    uuid NULL,                      -- pairs the two halves of a transfer
  order_id       uuid NULL,                      -- the order that sold / took back the items
  note           text NULL CHECK (note IS NULL OR char_length(note) <= 200),
  actor_user_id  uuid NULL,                      -- the staff member (NULL for a system job)
  created_at     timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS shop_stock_movements_tenant_idx ON shop_stock_movements (tenant_id);
CREATE INDEX IF NOT EXISTS shop_stock_movements_item_idx
  ON shop_stock_movements (tenant_id, product_id, scope_id, created_at DESC);
CREATE INDEX IF NOT EXISTS shop_stock_movements_recent_idx
  ON shop_stock_movements (tenant_id, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS shop_stock_movements_scope_path_gist
  ON shop_stock_movements USING GIST (scope_path);
ALTER TABLE shop_stock_movements ENABLE ROW LEVEL SECURITY;
ALTER TABLE shop_stock_movements FORCE ROW LEVEL SECURITY;
CREATE POLICY shop_stock_movements_tenant_isolation ON shop_stock_movements
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY shop_stock_movements_migration_bypass ON shop_stock_movements
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
