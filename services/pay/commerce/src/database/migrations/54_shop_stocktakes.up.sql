-- Shop stocktakes (ACA-776, P31): a whole-branch count of kit stock. Staff open a stocktake at a
-- node, which lists every kit product (and size) with the level the shelf held at that moment;
-- they type what they counted (blind — the count never moves stock on its own), then post it: one
-- `counted` movement per counted line, in one transaction, carrying the stocktake's id, sets the
-- shelf to the count. A line counted to the same level keeps a delta-0 movement as the proof.
-- One open stocktake per node. No personal data: counts, sizes, product / node ids, a short staff
-- note and the staff user ids.
--
-- Both tables: RLS ENABLE + FORCE, tenant isolation + migration bypass (as `shop_stock`).

CREATE TABLE shop_stocktakes (
  id                 uuid PRIMARY KEY,           -- sst_…
  tenant_id          uuid NOT NULL,
  scope_id           uuid NOT NULL,              -- the node (branch) being counted
  scope_path         ltree NOT NULL,
  status             text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'posted', 'cancelled')),
  note               text NULL CHECK (note IS NULL OR char_length(note) <= 200),
  opened_by_user_id  uuid NULL,
  opened_at          timestamptz NOT NULL,
  closed_by_user_id  uuid NULL,                  -- who posted or cancelled it
  closed_at          timestamptz NULL,
  version            integer NOT NULL DEFAULT 1,
  updated_at         timestamptz NOT NULL,
  CHECK ((status = 'open') = (closed_at IS NULL))
);
CREATE INDEX IF NOT EXISTS shop_stocktakes_tenant_idx ON shop_stocktakes (tenant_id);
CREATE INDEX IF NOT EXISTS shop_stocktakes_recent_idx
  ON shop_stocktakes (tenant_id, opened_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS shop_stocktakes_scope_path_gist ON shop_stocktakes USING GIST (scope_path);
CREATE UNIQUE INDEX IF NOT EXISTS shop_stocktakes_one_open_per_node
  ON shop_stocktakes (tenant_id, scope_id) WHERE status = 'open';
ALTER TABLE shop_stocktakes ENABLE ROW LEVEL SECURITY;
ALTER TABLE shop_stocktakes FORCE ROW LEVEL SECURITY;
CREATE POLICY shop_stocktakes_tenant_isolation ON shop_stocktakes
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY shop_stocktakes_migration_bypass ON shop_stocktakes
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- One row per product (and size) on the sheet. `expected` is the shelf when the stocktake was
-- opened; `counted` stays NULL until someone counts it; `posted_delta` is the change the post made.
CREATE TABLE shop_stocktake_lines (
  tenant_id     uuid NOT NULL,
  stocktake_id  uuid NOT NULL REFERENCES shop_stocktakes (id) ON DELETE CASCADE,
  product_id    uuid NOT NULL REFERENCES products (id) ON DELETE CASCADE,
  variant       text NOT NULL DEFAULT '',        -- '' when the product has no sizes
  expected      integer NOT NULL CHECK (expected >= 0),
  counted       integer NULL CHECK (counted IS NULL OR counted >= 0),
  posted_delta  integer NULL,
  counted_at    timestamptz NULL,
  PRIMARY KEY (tenant_id, stocktake_id, product_id, variant)
);
CREATE INDEX IF NOT EXISTS shop_stocktake_lines_tenant_idx ON shop_stocktake_lines (tenant_id);
ALTER TABLE shop_stocktake_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE shop_stocktake_lines FORCE ROW LEVEL SECURITY;
CREATE POLICY shop_stocktake_lines_tenant_isolation ON shop_stocktake_lines
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY shop_stocktake_lines_migration_bypass ON shop_stocktake_lines
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- The movements a post writes name their stocktake (NULL for every other movement).
ALTER TABLE shop_stock_movements ADD COLUMN IF NOT EXISTS stocktake_id uuid NULL;
CREATE INDEX IF NOT EXISTS shop_stock_movements_stocktake_idx
  ON shop_stock_movements (tenant_id, stocktake_id) WHERE stocktake_id IS NOT NULL;
