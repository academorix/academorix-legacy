-- Founding offers (backlog L13, owner decision 2026-11-11). An operator may attach an offer key
-- (`@academorix/domain` FOUNDING_OFFERS, e.g. `founding_2026`: Pro at AED 249 a month, locked 12
-- months) to an academy invite. Founding with that invite copies the key onto the academy's plan
-- record; the subscription checkout then charges the offer's price for the offer's plan. The key is
-- checked in code against the catalogue (an unknown key prices nothing). No personal data.
ALTER TABLE academy_invites ADD COLUMN offer text NULL;
ALTER TABLE tenant_plans ADD COLUMN offer text NULL;
ALTER TABLE tenant_plans ADD COLUMN offer_granted_at timestamptz NULL;

-- L13 review (finding 2): who holds an offer, so the cap (`maxGrants`) can be counted across
-- academies without opening each one. Global like academy_invites (written and read by tenancy only,
-- code-enforced; academy public id, invite id and operator id only, no personal data). A row is
-- written when an offer invite is redeemed (tenant_id filled once the academy exists) or when an
-- operator sets the offer on an academy; clearing it stamps cleared_at. The cap counts rows not
-- cleared plus open, unexpired offer invites.
CREATE TABLE founding_offer_grants (
  id          uuid PRIMARY KEY,
  offer       text NOT NULL,
  tenant_id   text NULL,          -- ten_… once the academy exists
  invite_id   uuid NULL REFERENCES academy_invites (id),
  granted_by  text NOT NULL,      -- usr_… of the founder (redemption) or the operator
  granted_at  timestamptz NOT NULL DEFAULT now(),
  cleared_at  timestamptz NULL
);
CREATE INDEX founding_offer_grants_active_idx ON founding_offer_grants (offer) WHERE cleared_at IS NULL;
CREATE UNIQUE INDEX founding_offer_grants_tenant_idx ON founding_offer_grants (tenant_id)
  WHERE tenant_id IS NOT NULL AND cleared_at IS NULL;
