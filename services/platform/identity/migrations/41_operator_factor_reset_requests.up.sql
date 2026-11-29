-- ACA-2707 wave 0: "Reset second step" on the Ops roster takes two operators, and an operator may
-- withdraw their own pending recovery request.
--
-- Numbered 41, not 39: train 22d carries identity 36_sso_step_up and 37_sso_domain_lapse (auth realm
-- r5) and moves the lockout migrations to 38 / 39, so the desktop sign-in migration of this wave
-- is expected to move to 40 there. 41 is free on both lines (the migration check refuses only duplicates).
--
-- operator_factor_reset_requests: an operator holding `roster` asks for another roster member's
-- second factors to be cleared, with a reason. Nothing changes by asking: ANOTHER operator holding
-- `roster` or `platform_config` approves with a second factor of their own proved in the last few
-- minutes (never the asker, never the target), within 24 hours (`expires_at`). The approval clears
-- the target's factors in the same transaction (operator-factor-reset.ts). A decline, a withdrawal
-- by the asker and a lapse close it; every step is a security event, and the Support Service writes
-- the operator trail. The reason is the asker's operator free text, shown to the approvers.
--
-- Global like the rest of identity's account tables (no tenant): only the Support Service's Ops
-- endpoints reach it, through internal identity endpoints (enforced in code). Dies with the target's
-- or the asker's account (cascade).
CREATE TABLE IF NOT EXISTS operator_factor_reset_requests (
  id uuid PRIMARY KEY,
  target_user_id text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  requested_by_user_id text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  reason text NOT NULL,
  status text NOT NULL CHECK (status IN ('pending', 'approved', 'declined', 'cancelled', 'lapsed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  -- no approval at or after this moment: a pending request then reads (and is recorded) as lapsed
  expires_at timestamptz NOT NULL,
  decided_by text NULL,             -- usr_… of the approving, declining or withdrawing operator
  decided_at timestamptz NULL,
  CHECK (target_user_id <> requested_by_user_id)
);
-- One pending request per target: asking again returns it.
CREATE UNIQUE INDEX IF NOT EXISTS operator_factor_reset_pending_idx
  ON operator_factor_reset_requests (target_user_id) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS operator_factor_reset_status_idx
  ON operator_factor_reset_requests (status, created_at);

-- A requester may withdraw a pending recovery request (operator-recovery.ts): 'cancelled'.
ALTER TABLE operator_recovery_requests
  DROP CONSTRAINT IF EXISTS operator_recovery_requests_status_check;
ALTER TABLE operator_recovery_requests
  ADD CONSTRAINT operator_recovery_requests_status_check
  CHECK (status IN ('pending', 'approved', 'declined', 'cancelled', 'used', 'lapsed'));
