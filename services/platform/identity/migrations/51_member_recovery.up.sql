-- ACA-2768: a member who lost every second factor recovers by themself, after a wait
-- (member-recovery.ts; the rules and the threat model in member-recovery-rule.ts).
--
-- Numbered 51, the next free identity number on the hub: 42 (held for this issue by migration 43's
-- header) is now train 22d's desktop sign-in migration on the r2 lines, and 44..50 are taken by the
-- later identity waves (44..48 on w5..w9, 49 and 50 on w2). A lower number would be skipped by Encore
-- wherever a later wave's migration is already applied.
--
-- member_recovery_codes: the emailed six-digit code that proves the mailbox, in the browser that
-- asked. Only a keyed hash of the code (HMAC under the server secret, verify-email-code.ts) and the
-- SHA-256 of the asking browser's verifier (the challenge) are kept. Five tries; ten minutes; at
-- most three live rows per account. Rows are deleted a day after they lapse (the job).
--
-- member_recovery_requests: the request the code opens. Nothing is restored by it: it waits until
-- wait_until (72 hours by default; the longest of the platform's and the member's academies'
-- `security.recovery.waitHours`), then the job clears the factors and opens a 24-hour set-up window
-- (enrol_until). Tokens are stored only as SHA-256: cancel_hash is the "This wasn't me" link of the
-- request-time notices, close_hash the one in the completion notice, status_hash the requesting
-- browser's status token. shortened_by records a verified identity that shortened the wait.
--
-- Global like identity's other account tables (no tenant; one person's own account): enforced in
-- code. Everything dies with the account (cascade). One waiting request per account.
CREATE TABLE IF NOT EXISTS member_recovery_codes (
  id uuid PRIMARY KEY,
  user_id text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  code_hash text NOT NULL,
  challenge text NOT NULL,
  attempts integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  used_at timestamptz NULL
);
CREATE INDEX IF NOT EXISTS member_recovery_codes_live_idx
  ON member_recovery_codes (user_id, challenge) WHERE used_at IS NULL;

CREATE TABLE IF NOT EXISTS member_recovery_requests (
  id uuid PRIMARY KEY,
  user_id text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  status text NOT NULL CHECK (status IN ('waiting', 'cancelled', 'completed', 'closed', 'refused')),
  created_at timestamptz NOT NULL DEFAULT now(),
  wait_until timestamptz NOT NULL,
  wait_hours integer NOT NULL,
  cancel_hash text NOT NULL,
  close_hash text NULL,
  status_hash text NOT NULL,
  shortened_by text NULL CHECK (shortened_by IN ('uae_pass')),
  completed_at timestamptz NULL,
  enrol_until timestamptz NULL,
  ended_at timestamptz NULL,
  ended_via text NULL
    CHECK (ended_via IN ('link', 'factor_sign_in', 'window', 'operator', 'official', 'no_factor'))
);
CREATE UNIQUE INDEX IF NOT EXISTS member_recovery_open_idx
  ON member_recovery_requests (user_id) WHERE status = 'waiting';
CREATE INDEX IF NOT EXISTS member_recovery_due_idx
  ON member_recovery_requests (wait_until) WHERE status = 'waiting';
CREATE INDEX IF NOT EXISTS member_recovery_window_idx
  ON member_recovery_requests (user_id, enrol_until) WHERE status = 'completed';
CREATE UNIQUE INDEX IF NOT EXISTS member_recovery_cancel_idx ON member_recovery_requests (cancel_hash);
CREATE UNIQUE INDEX IF NOT EXISTS member_recovery_close_idx
  ON member_recovery_requests (close_hash) WHERE close_hash IS NOT NULL;
CREATE INDEX IF NOT EXISTS member_recovery_status_hash_idx ON member_recovery_requests (status_hash);
