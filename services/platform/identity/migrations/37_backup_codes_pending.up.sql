-- ACA-2707 (verification round): backup codes made while an authenticator app is being set up are
-- PENDING. `/two-factor/enable` only starts a set-up (Better Auth stores the secret unverified); the
-- codes shown with it prove nothing until the app's first code turns it on
-- (`/two-factor/verify-totp`), which makes them the account's codes and forgets the earlier ones in
-- one transaction (backup-codes.ts `activatePendingBackupCodes`). A set-up that is never confirmed
-- leaves the account's usable codes as they were; starting another replaces only the pending set.
-- Every read that counts or accepts a code skips pending rows (backup-codes.ts, step-up.ts).
ALTER TABLE backup_codes ADD COLUMN IF NOT EXISTS pending boolean NOT NULL DEFAULT false;
