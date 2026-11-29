-- identity: the member's preferred name (spec 057 V.35, profile completion). What coaches and the
-- app call them; their legal name stays in "name". Personal, global like "user"; written only by
-- the member themself (PATCH /identity/me/profile) and cleared by the account erase job.
ALTER TABLE "user" ADD COLUMN IF NOT EXISTS "preferredName" text;
