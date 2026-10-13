-- development: the player card's extras — coach-awarded special cards and the card photo.
-- The academy's card settings (`hideNumbersUnderAge`) live in dev_settings (2_goals), which
-- this service now owns outright: `PUT /development/player-card/settings` writes it.
-- Tenant isolation: both tables are tenant-owned (RLS ENABLE + FORCE, policy on
-- app.tenant_id; template: @academorix/db tenantTableSql).

CREATE TABLE special_cards (
  id               uuid PRIMARY KEY,               -- spc_…
  tenant_id        uuid NOT NULL,
  athlete_id       uuid NOT NULL,
  sport_key        text NOT NULL,
  kind             text NOT NULL,                  -- player_of_match | most_improved | tournament | graduate
  title            text NULL,                      -- "vs Al Riffa" — no school or location
  awarded_on       text NOT NULL,                  -- IsoDate
  awarded_by       uuid NOT NULL,                  -- usr_…
  awarded_by_name  text NOT NULL,
  created_at       timestamptz NOT NULL
);
CREATE INDEX special_cards_athlete_idx ON special_cards (athlete_id, awarded_on DESC);

-- One row per athlete. The portrait is decided on read: without photo consent it is always
-- the silhouette, even though the stored refs are kept until someone removes them.
CREATE TABLE card_photos (
  athlete_id   uuid PRIMARY KEY,                   -- ath_…
  tenant_id    uuid NOT NULL,
  photo_uri    text NULL,                          -- PII (a child's photo): object-storage ref
  cutout_uri   text NULL,                          -- PII: the on-device cut-out
  updated_by   uuid NOT NULL,
  updated_at   timestamptz NOT NULL
);

-- special_cards: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS special_cards_tenant_idx ON special_cards (tenant_id);
ALTER TABLE special_cards ENABLE ROW LEVEL SECURITY;
ALTER TABLE special_cards FORCE ROW LEVEL SECURITY;
CREATE POLICY special_cards_tenant_isolation ON special_cards
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY special_cards_migration_bypass ON special_cards
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- card_photos: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS card_photos_tenant_idx ON card_photos (tenant_id);
ALTER TABLE card_photos ENABLE ROW LEVEL SECURITY;
ALTER TABLE card_photos FORCE ROW LEVEL SECURITY;
CREATE POLICY card_photos_tenant_isolation ON card_photos
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY card_photos_migration_bypass ON card_photos
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
