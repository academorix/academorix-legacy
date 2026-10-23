-- identity: when this session last proved a second factor (docs/policies/tenant-erasure.md, row
-- 7.10). Stamped at sign-in when a factor was used (the session create hook) and by
-- POST /identity/me/step-up; read as AuthData.secondFactorAt so a destructive owner action
-- (closing the academy) can ask for a fresh one. Never accepted as Better Auth input.
ALTER TABLE "session" ADD COLUMN IF NOT EXISTS "secondFactorAt" timestamptz NULL;
