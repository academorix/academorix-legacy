-- Founding offers (backlog L13, owner decision 2026-11-11). An operator may attach an offer key
-- (`@academorix/domain` FOUNDING_OFFERS, e.g. `founding_2026`: Pro at AED 249 a month, locked 12
-- months) to an academy invite. Founding with that invite copies the key onto the academy's plan
-- record; the subscription checkout then charges the offer's price for the offer's plan. The key is
-- checked in code against the catalogue (an unknown key prices nothing). No personal data.
ALTER TABLE academy_invites ADD COLUMN offer text NULL;
ALTER TABLE tenant_plans ADD COLUMN offer text NULL;
ALTER TABLE tenant_plans ADD COLUMN offer_granted_at timestamptz NULL;
