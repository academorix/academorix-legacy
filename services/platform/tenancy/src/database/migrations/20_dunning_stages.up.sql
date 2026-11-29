-- Automatic suspension stages (row 2.71, owner decision D-10, 2026-10-18). An academy whose
-- Academorix renewal stays unpaid becomes read-only for staff after `billing.dunning.readOnlyDays`
-- (default 14) and suspended after `billing.dunning.suspendDays` (default 30); data is kept and a
-- paid invoice restores it at once. tenant_subscriptions already has RLS ENABLE + FORCE (11).
ALTER TABLE tenant_subscriptions
  ADD COLUMN IF NOT EXISTS unpaid_since timestamptz,       -- first failed renewal not yet paid; null = paid up
  ADD COLUMN IF NOT EXISTS dunning_stage text              -- null | read_only | suspended (set by the hourly sweep)
    CHECK (dunning_stage IS NULL OR dunning_stage IN ('read_only', 'suspended')),
  ADD COLUMN IF NOT EXISTS dunning_hold_until timestamptz; -- operator override: no stage before this time
