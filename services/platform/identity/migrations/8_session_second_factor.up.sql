-- identity: the second factor a session's sign-in completed (spec 044; required by the Operator
-- Console, spec 046 criterion 5.3). Stamped by identity when Better Auth creates the session
-- (identity/second-factor.ts): 'totp', 'backup_code' or 'passkey'; null = none (password, magic
-- link, social, trusted device, dev sign-in, impersonation). Better Auth never accepts it as input.
ALTER TABLE "session" ADD COLUMN IF NOT EXISTS "secondFactor" text NULL;
