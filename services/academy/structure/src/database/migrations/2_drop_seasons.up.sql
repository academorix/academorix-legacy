-- One owner for seasons (row 2.40, gap audit G.3): tenancy's structure_seasons /
-- structure_registration_windows / structure_age_rules are what the console, the rollover,
-- tenantContext and season-changed read and write. This service's copies were written only by
-- the demo-world mirror and by endpoints no client called, so they go. Policies and indexes
-- drop with their tables. structure_team_profiles.season_id now refers to tenancy's season id.

DROP TABLE IF EXISTS structure_age_rules;
DROP TABLE IF EXISTS structure_registration_windows;
DROP TABLE IF EXISTS structure_seasons;
