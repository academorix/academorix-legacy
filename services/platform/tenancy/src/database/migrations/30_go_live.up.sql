-- Setup mode (feedback #37 / #49): a self-served academy starts "not live" — nothing reaches
-- families until the owner presses Go live (tenancy/readiness.ts). NULL = in setup mode.
-- Every academy that exists today is already live.
ALTER TABLE tenants ADD COLUMN live_at timestamptz NULL;
UPDATE tenants SET live_at = now();
