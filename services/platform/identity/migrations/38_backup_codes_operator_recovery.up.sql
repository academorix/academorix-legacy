-- ACA-2707: backup codes we can store HASHED, a lockout for accounts without an authenticator app,
-- and operator recovery requests.
--
-- backup_codes: ten single-use codes per account, shown once when they are made. Better Auth keeps
-- its own backup codes encrypted (reversible), so identity keeps them here instead, as a keyed hash
-- (HMAC-SHA-256 of the account and the code under the server secret, backup-code-rule.ts) and
-- compares in constant time. Using one sets used_at in the same statement that checks it is unused,
-- so a code can never be used twice, even by two requests at once. Better Auth's own codes are no
-- longer made or accepted (backup-codes-plugin.ts).
--
-- factor_lockouts: the wrong-code counter and lockout of an account that has no authenticator app
-- (no "twoFactor" row, whose own failedVerificationCount / lockedUntil Better Auth counts for TOTP).
-- An account with an app keeps using those columns, so codes from the app and backup codes share one
-- counter and one lockout (backup-codes.ts).
--
-- operator_recovery_requests: an operator who can use none of their second factors asks for
-- recovery after the email link. Nothing is restored by asking: another operator holding
-- platform_config approves after their own fresh second factor and after the waiting period; the
-- approval only lets the requester's NEXT sign-in enrol a new factor, once, within a few days. It
-- grants no operator authority (operator-recovery.ts). Every step is a security event.
--
-- Global like the rest of identity's account tables (no tenant); enforced in code. Everything dies
-- with the account (cascade).
CREATE TABLE IF NOT EXISTS backup_codes (
  id uuid PRIMARY KEY,
  user_id text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  code_hash text NOT NULL,
  batch_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  used_at timestamptz NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS backup_codes_user_hash_idx ON backup_codes (user_id, code_hash);
CREATE INDEX IF NOT EXISTS backup_codes_unused_idx ON backup_codes (user_id) WHERE used_at IS NULL;

CREATE TABLE IF NOT EXISTS factor_lockouts (
  user_id text PRIMARY KEY REFERENCES "user" ("id") ON DELETE CASCADE,
  failed_count integer NOT NULL DEFAULT 0,
  locked_until timestamptz NULL
);

CREATE TABLE IF NOT EXISTS operator_recovery_requests (
  id uuid PRIMARY KEY,
  user_id text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  status text NOT NULL CHECK (status IN ('pending', 'approved', 'declined', 'used', 'lapsed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  -- no approval before this moment (the waiting period, shown to the requester)
  wait_until timestamptz NOT NULL,
  decided_by text NULL,             -- usr_… of the approving or declining operator
  decided_at timestamptz NULL,
  -- an approval lets the next sign-in enrol a new factor until this moment
  usable_until timestamptz NULL,
  used_at timestamptz NULL
);
-- One open request per account: asking again while one is pending or approved returns it.
CREATE UNIQUE INDEX IF NOT EXISTS operator_recovery_open_idx
  ON operator_recovery_requests (user_id) WHERE status IN ('pending', 'approved');
CREATE INDEX IF NOT EXISTS operator_recovery_status_idx
  ON operator_recovery_requests (status, created_at);
