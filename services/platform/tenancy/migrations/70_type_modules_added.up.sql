-- ACA-2583 (CTO ruling 2, 28 Nov 2026): the modules an operator added to an academy's business
-- type ("modules added to this type"), kept with the academy's structure here in tenancy so the
-- server's business-type rule (medical, medical records and front desk through the type gate;
-- competition and progress through moduleFlag) never needs config: a config outage can't change
-- a medical read. Module keys only, each one the business type leaves out (FEATURE_MODULES in
-- @academorix/api), sorted, no repeats; written only by the operator endpoint (support, step-up,
-- audited) and the one-time move below.
--
-- `type_modules_moved_at`: when config's stored tenant overrides of `true` for those modules (the
-- 18 Oct 2026 path, read as "on despite the type") were copied into the list, once per academy, by
-- tenancy's `moveLegacyTypeOptIns` job; null until then.
--
-- `tenants` is a global registry (its own id IS the tenant id; no RLS) — unchanged.

ALTER TABLE tenants
  ADD COLUMN type_modules_added jsonb NOT NULL DEFAULT '[]'
    CONSTRAINT tenants_type_modules_added_array CHECK (jsonb_typeof(type_modules_added) = 'array'),
  ADD COLUMN type_modules_moved_at timestamptz;
