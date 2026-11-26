-- Emergency alerts: the hand-off moves off the request and a sweeper finishes interrupted sends
-- (ACA-2190).
--
--   emergency_recipients.notified_at
--                         when THIS recipient was handed off to notifications (confirmed, per
--                         chunk). A recipient sees the alert only from then on, and the hand-off
--                         resumes with the recipients that have none, so a crash, a restart or a
--                         second attempt carries on exactly where the last confirmed chunk ended.
--   handoff_requested_at  when the send (or Send again) asked for the hand-off; stored in the same
--                         transaction as the alert, so a process that dies before it stages the
--                         job leaves a row the sweeper finds. Null = nothing was asked for.
--   handoff_lease         the attempt that holds the hand-off now (one at a time per alert); its
--                         `handoff_started_at` is a heartbeat, moved on by every confirmed chunk.
--   handoff_sweeps        sweeps that found the hand-off idle and ran it again, since the last
--                         confirmed chunk; the sweeper gives up after a few with no progress.
--   handoff_gave_up_at    the sweeper gave up: on-call was paged and the alert reads "Not sent to
--                         everyone"; Send again asks for the hand-off afresh.
ALTER TABLE emergency_recipients ADD COLUMN IF NOT EXISTS notified_at timestamptz NULL;
ALTER TABLE emergency_broadcasts ADD COLUMN IF NOT EXISTS handoff_requested_at timestamptz NULL;
ALTER TABLE emergency_broadcasts ADD COLUMN IF NOT EXISTS handoff_lease uuid NULL;
ALTER TABLE emergency_broadcasts ADD COLUMN IF NOT EXISTS handoff_sweeps integer NOT NULL DEFAULT 0;
ALTER TABLE emergency_broadcasts ADD COLUMN IF NOT EXISTS handoff_gave_up_at timestamptz NULL;

-- The sweeper reads only the alerts still owed a hand-off.
CREATE INDEX IF NOT EXISTS emergency_broadcasts_handoff_pending_idx
  ON emergency_broadcasts (tenant_id, handoff_requested_at)
  WHERE handoff_requested_at IS NOT NULL AND handoff_completed_at IS NULL
    AND closed_at IS NULL AND handoff_gave_up_at IS NULL;

-- Recipients of an alert stored before this migration: those handed off in full are all notified
-- at the alert's own time, a partly handed-off alert has its first `handed_off` recipients
-- (recipient order, the order the hand-off used) notified. An alert still mid-send at deploy (sent in
-- the last hour, notified, not finished, closed or discarded) gets `handoff_requested_at` = its
-- `sent_at`, so the sweeper finishes it if its old job is lost. The table has RLS ENABLE + FORCE,
-- so the block runs with the migration bypass like migration 8. migrations-backfill.test.ts runs it.
-- backfill:begin
SELECT set_config('app.bypass_rls', 'on', false);
UPDATE emergency_recipients r
   SET notified_at = x.at
  FROM (SELECT r2.broadcast_id, r2.user_id, b.notified_at AS at, b.handed_off, b.handoff_completed_at,
               row_number() OVER (PARTITION BY r2.broadcast_id ORDER BY r2.user_id) AS rn
          FROM emergency_recipients r2
          JOIN emergency_broadcasts b ON b.id = r2.broadcast_id
         WHERE b.notified_at IS NOT NULL) x
 WHERE r.broadcast_id = x.broadcast_id AND r.user_id = x.user_id AND r.notified_at IS NULL
   AND (x.handoff_completed_at IS NOT NULL OR x.rn <= x.handed_off);
UPDATE emergency_broadcasts
   SET handoff_requested_at = sent_at
 WHERE handoff_requested_at IS NULL AND handoff_completed_at IS NULL
   AND closed_at IS NULL AND discarded_at IS NULL AND notified_at IS NOT NULL
   AND sent_at > now() - interval '1 hour';
SELECT set_config('app.bypass_rls', '', false);
-- backfill:end
