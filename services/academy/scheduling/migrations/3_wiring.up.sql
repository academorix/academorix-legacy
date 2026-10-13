-- Integration wiring (agent-wiring, 2026-09-29). Additive only.

-- Match events kept in step with competition fixtures (keyed on the fixture) + home / away.
ALTER TABLE events ADD COLUMN fixture_id text NULL;
ALTER TABLE events ADD COLUMN home_away text NULL;           -- home | away (matches)
CREATE UNIQUE INDEX events_fixture_uq ON events (tenant_id, fixture_id) WHERE fixture_id IS NOT NULL;

-- Team level (studio) + the tenancy.team-changed revision the row holds.
ALTER TABLE teams ADD COLUMN level text NOT NULL DEFAULT '';
ALTER TABLE teams ADD COLUMN structure_revision integer NOT NULL DEFAULT 0;

-- Roster facts studio shows: squad number, position, eligibility (from medical clearance).
ALTER TABLE roster_members ADD COLUMN enrollment_id text NULL;
ALTER TABLE roster_members ADD COLUMN jersey_number integer NULL;
ALTER TABLE roster_members ADD COLUMN position text NULL;
ALTER TABLE roster_members ADD COLUMN eligibility text NULL;  -- eligible | ineligible | null (unknown)
