-- Shop collections (ACA-774, P28 slice 1): a named, ordered, publishable group of catalogue
-- products ("Kits", "Training wear"). The Shop door of "one home, many doors": it says what is
-- sold and in what order; the price stays on `products`, stock lives in the inventory ledger.
-- Tenant-wide like `products` (no scope column). No personal data: names, slugs, ids, order.
--
-- Both tables: RLS ENABLE + FORCE, tenant isolation + migration bypass (as `products`).

CREATE TABLE shop_collections (
  id          uuid PRIMARY KEY,                  -- shc_…
  tenant_id   uuid NOT NULL,
  name        text NOT NULL,
  slug        text NOT NULL CHECK (slug = lower(slug) AND slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  description text NULL,
  sort_order  integer NOT NULL DEFAULT 0,
  published   boolean NOT NULL DEFAULT false,
  version     integer NOT NULL DEFAULT 1,
  created_at  timestamptz NOT NULL,
  updated_at  timestamptz NOT NULL,
  CONSTRAINT shop_collections_slug_unique UNIQUE (tenant_id, slug)
);
CREATE INDEX IF NOT EXISTS shop_collections_tenant_idx ON shop_collections (tenant_id);
ALTER TABLE shop_collections ENABLE ROW LEVEL SECURITY;
ALTER TABLE shop_collections FORCE ROW LEVEL SECURITY;
CREATE POLICY shop_collections_tenant_isolation ON shop_collections
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY shop_collections_migration_bypass ON shop_collections
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- A product sits in a collection once, at a position. The product row is the same tenant's (the
-- API reads it under the tenant's RLS before it writes the link).
CREATE TABLE shop_collection_products (
  tenant_id     uuid NOT NULL,
  collection_id uuid NOT NULL REFERENCES shop_collections (id) ON DELETE CASCADE,
  product_id    uuid NOT NULL REFERENCES products (id) ON DELETE CASCADE,
  sort_order    integer NOT NULL DEFAULT 0,
  PRIMARY KEY (collection_id, product_id)
);
CREATE INDEX IF NOT EXISTS shop_collection_products_tenant_idx ON shop_collection_products (tenant_id);
CREATE INDEX IF NOT EXISTS shop_collection_products_product_idx ON shop_collection_products (product_id);
ALTER TABLE shop_collection_products ENABLE ROW LEVEL SECURITY;
ALTER TABLE shop_collection_products FORCE ROW LEVEL SECURITY;
CREATE POLICY shop_collection_products_tenant_isolation ON shop_collection_products
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY shop_collection_products_migration_bypass ON shop_collection_products
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
