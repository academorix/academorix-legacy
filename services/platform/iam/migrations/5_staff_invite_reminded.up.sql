-- Staff invite expiry reminder (notification gap NS7, 2026-11-11): the sweep reminds the inviter
-- (in-app) and the invitee (email) once, shortly before a pending invite expires. `reminded_at`
-- records that it was done. No new PII; RLS on the table is unchanged (ENABLE + FORCE, migration 2).
ALTER TABLE staff_invites ADD COLUMN reminded_at timestamptz NULL;
