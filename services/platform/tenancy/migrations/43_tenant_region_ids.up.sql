-- ADR 0046 (regional cells), Phase 0: a tenant's data region is a region id from the registry
-- (`DATA_REGION_REGISTRY` in packages/academorix/domain/src/platform/data-regions.ts), not the placeholder
-- 'primary' of migration 17. Every academy we hold today lives in the UAE (AWS me-central-1), so
-- every 'primary' becomes 'uae'. The CHECK lists every registry id (live, coming soon or planned); which
-- region a cell accepts is the service's rule (`provisionTenant`: this cell's region only).
--
-- DEPLOY WINDOW: the CHECK also keeps 'primary' for THIS release. While the migration runs ahead
-- of the new code, and after a code rollback, the previous release still writes 'primary';
-- refusing it would fail those inserts. The new code writes 'uae' only. 'primary' is dropped from
-- the CHECK by a new migration in the next release, once no old code can run. Until then
-- `data-region.test.ts` keeps the list equal to the registry ids plus 'primary'.
--
-- Idempotent: the constraint is dropped first, the rewrite only touches 'primary', and the
-- default is set to the same value again on a re-run.
--
-- Down (by hand, only before a second region holds any academy):
--   ALTER TABLE tenants DROP CONSTRAINT IF EXISTS tenants_data_region_check;
--   UPDATE tenants SET data_region = 'primary' WHERE data_region = 'uae';
--   ALTER TABLE tenants ALTER COLUMN data_region SET DEFAULT 'primary';
--   ALTER TABLE tenants ADD CONSTRAINT tenants_data_region_check CHECK (data_region IN ('primary'));
--
-- `tenants` is a global registry (its own id IS the tenant id; no RLS) — unchanged.

ALTER TABLE tenants DROP CONSTRAINT IF EXISTS tenants_data_region_check;

UPDATE tenants SET data_region = 'uae' WHERE data_region = 'primary';

ALTER TABLE tenants ALTER COLUMN data_region SET DEFAULT 'uae';

ALTER TABLE tenants
  ADD CONSTRAINT tenants_data_region_check CHECK (data_region IN ('uae', 'ksa', 'bhr', 'primary'));
