-- roster_members.role: the squad role the RosterMemberRow entity already maps
-- (captain | vice_captain | trialist | member). The entity gained it without a migration, so
-- every roster upsert failed ("column role does not exist").
ALTER TABLE roster_members ADD COLUMN IF NOT EXISTS role text NOT NULL DEFAULT 'member';

-- teams.capacity: likewise mapped by the TeamRow entity without a migration (schema drift).
ALTER TABLE teams ADD COLUMN IF NOT EXISTS capacity jsonb NULL;
