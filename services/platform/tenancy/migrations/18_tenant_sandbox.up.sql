-- Sandbox academies (row 20.28, owner answer 2026-10-17 "Environments"): a live academy may have
-- one sandbox — a separate tenant (its own id, so every RLS boundary holds) in the same account,
-- created on demand from Settings. `sandbox_of` is the live academy it belongs to; null for a
-- live academy. A sandbox never holds a plan row (no billing, no trial sweep), its external
-- notifications reach staff only (notifications/core.ts), and "Copy settings to live" copies
-- branding, sports and level labels — never people or money data (tenancy/sandbox.ts).
--
-- `tenants` is a global registry (its own id IS the tenant id; no RLS) — unchanged.

ALTER TABLE tenants ADD COLUMN sandbox_of uuid REFERENCES tenants (id);
CREATE UNIQUE INDEX tenants_one_sandbox ON tenants (sandbox_of) WHERE sandbox_of IS NOT NULL;
