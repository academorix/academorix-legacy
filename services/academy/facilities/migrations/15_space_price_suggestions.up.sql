-- facilities: use and money by space, with off-peak price suggestions (ACA-1495, LV8), behind the flag
-- facilities.spaceMoney (off everywhere) and the money module gate (`payments`, ACA-2235).
--
-- space_price_suggestions: one off-peak price suggestion for a space whose price is set on the space itself, made by
-- the server's rule from the space's use (space-money-core.ts). A suggestion never applies itself: a manager proposes
-- a price (`proposed`) and ANOTHER manager approves it (`applied`, the space's price changes in the same transaction)
-- or rejects it. The proposer may withdraw; an open suggestion may be dismissed; a new run supersedes the open ones;
-- a live one past `expires_at` expires.
--
-- Money is integer minor units, ratios integer basis points: never a float. `basis` holds counts only (minutes, basis
-- points, weekdays); no person, hirer or title. The ids of the people who proposed and decided are user ids
-- (internal). Number 15, not 6: development's highest facilities migration is 5, and branches in flight hold 6 to 14
-- (ACA-2851: a migration at or below an applied version never runs).
--
-- New table only.

CREATE TABLE space_price_suggestions (
  id                       uuid PRIMARY KEY,            -- fps_…
  tenant_id                uuid NOT NULL,
  scope_id                 uuid NOT NULL,               -- the space's branch node
  scope_path               ltree NOT NULL,
  space_id                 uuid NOT NULL,               -- the scheduling resource (res_…) whose price it concerns
  status                   text NOT NULL,               -- open | proposed | applied | rejected | withdrawn | dismissed | superseded | expired
  direction                text NOT NULL,               -- lower | raise
  currency                 text NOT NULL,
  current_minor            int NOT NULL,                -- the space's own off-peak price per hour it was made on
  suggested_minor          int NOT NULL,
  change_bps               int NOT NULL,                -- signed basis points of current_minor
  basis                    jsonb NOT NULL,              -- counts only: look-back dates, off-peak minutes, basis points, quiet weekdays
  note                     text NOT NULL,               -- one plain sentence (the Assistant's, checked, or a fixed one)
  ai_generated             boolean NOT NULL,            -- true when the note is the Assistant's
  profile_version          int NOT NULL,                -- the space's facility profile version it was made on
  proposed_minor           int,                         -- the price a manager proposed
  proposed_by              uuid,
  proposed_at              timestamptz,
  decided_by               uuid,                        -- who approved, rejected or withdrew
  decided_at               timestamptz,
  applied_profile_version  int,                         -- the profile version the approval wrote
  expires_at               timestamptz NOT NULL,
  version                  int NOT NULL,                -- optimistic lock
  created_by               uuid NOT NULL,               -- who ran the suggestions
  created_at               timestamptz NOT NULL,
  updated_at               timestamptz NOT NULL,
  CONSTRAINT space_price_suggestions_status_check CHECK (
    status IN ('open', 'proposed', 'applied', 'rejected', 'withdrawn', 'dismissed', 'superseded', 'expired')
  ),
  CONSTRAINT space_price_suggestions_direction_check CHECK (direction IN ('lower', 'raise')),
  CONSTRAINT space_price_suggestions_currency_check CHECK (currency ~ '^[A-Z]{3}$'),
  CONSTRAINT space_price_suggestions_prices_check CHECK (
    current_minor BETWEEN 1 AND 1000000000
    AND suggested_minor BETWEEN 1 AND 1000000000
    AND suggested_minor <> current_minor
    AND (proposed_minor IS NULL OR (proposed_minor BETWEEN 1 AND 1000000000 AND proposed_minor <> current_minor))
  ),
  CONSTRAINT space_price_suggestions_change_check CHECK (change_bps BETWEEN -10000 AND 10000 AND change_bps <> 0),
  CONSTRAINT space_price_suggestions_basis_check CHECK (jsonb_typeof(basis) = 'object'),
  CONSTRAINT space_price_suggestions_note_check CHECK (char_length(note) BETWEEN 1 AND 240),
  CONSTRAINT space_price_suggestions_version_check CHECK (version >= 1 AND profile_version >= 0),
  -- A proposal names its price, who and when; an open suggestion has none of them.
  CONSTRAINT space_price_suggestions_proposal_check CHECK (
    (status = 'open' AND proposed_minor IS NULL AND proposed_by IS NULL AND proposed_at IS NULL)
    OR (status IN ('proposed', 'applied', 'rejected', 'withdrawn')
        AND proposed_minor IS NOT NULL AND proposed_by IS NOT NULL AND proposed_at IS NOT NULL)
    OR status IN ('dismissed', 'superseded', 'expired')
  ),
  -- The second-person rule, held by the database too: an applied or rejected price change was decided by someone
  -- other than its proposer; a withdrawal is the proposer's own.
  CONSTRAINT space_price_suggestions_second_person_check CHECK (
    (status IN ('applied', 'rejected')
      AND decided_by IS NOT NULL AND decided_at IS NOT NULL AND decided_by <> proposed_by)
    OR (status = 'withdrawn' AND decided_by IS NOT NULL AND decided_at IS NOT NULL AND decided_by = proposed_by)
    OR (status NOT IN ('applied', 'rejected', 'withdrawn') AND decided_by IS NULL)
  ),
  CONSTRAINT space_price_suggestions_applied_check CHECK (
    (status = 'applied') = (applied_profile_version IS NOT NULL)
  )
);

-- At most one live (open or proposed) suggestion per space.
CREATE UNIQUE INDEX IF NOT EXISTS space_price_suggestions_live_unique
  ON space_price_suggestions (tenant_id, space_id) WHERE status IN ('open', 'proposed');
CREATE INDEX IF NOT EXISTS space_price_suggestions_listing_idx
  ON space_price_suggestions (tenant_id, created_at DESC);

-- space_price_suggestions: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS space_price_suggestions_tenant_idx ON space_price_suggestions (tenant_id);
CREATE INDEX IF NOT EXISTS space_price_suggestions_scope_path_gist ON space_price_suggestions USING GIST (scope_path);
ALTER TABLE space_price_suggestions ENABLE ROW LEVEL SECURITY;
ALTER TABLE space_price_suggestions FORCE ROW LEVEL SECURITY;
CREATE POLICY space_price_suggestions_tenant_isolation ON space_price_suggestions
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY space_price_suggestions_migration_bypass ON space_price_suggestions
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
