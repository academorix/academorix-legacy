-- Row 20.18: a membership plan's price per commercial region (tenancy's Region, per branch):
-- [{ "regionId": "reg_…", "priceMinor": 60000, "currency": "AED" }]. Empty = the base price
-- everywhere (an academy with one region sees no change).
-- RLS: membership_plans keeps ENABLE + FORCE and its tenant policy; column only.
ALTER TABLE membership_plans ADD COLUMN region_prices jsonb NOT NULL DEFAULT '[]'::jsonb;
