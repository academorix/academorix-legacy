-- identity: a fresh second factor on an existing session (step-up). Stamped by
-- `POST /identity/me/step-up` (identity/step-up.ts) after the member re-entered a TOTP code from
-- their authenticator; a destructive action (closing an academy, docs/policies/tenant-erasure.md)
-- asks `stepUpFresh` whether it is younger than 10 minutes. Null = never stepped up. Better Auth
-- never reads or accepts it.
ALTER TABLE "session" ADD COLUMN IF NOT EXISTS "stepUpAt" timestamptz NULL;
