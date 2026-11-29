-- Row 20.35 (data residency): every academy records the data region it lives in, so a later
-- per-region split (decision 6.1, then an ADR) knows where each tenant's data belongs without a
-- backfill guess. Today there is one production environment, so every row is 'primary'.
-- Allowed values live in tenancy/internal.ts (DATA_REGIONS); the CHECK keeps the column honest.
--
-- `tenants` is a global registry (its own id IS the tenant id; no RLS) — unchanged.

ALTER TABLE tenants
  ADD COLUMN data_region text NOT NULL DEFAULT 'primary'
    CONSTRAINT tenants_data_region_check CHECK (data_region IN ('primary'));
