-- Row 15.17 / spec 058 E.14: which attendance outcome a booking's units last followed. The
-- consumer applies an `attendance-recorded` / `attendance-corrected` only when its revision is
-- newer than `attendance_revision`, reversing `applied_txn_id` first — so a replay or an
-- out-of-order older revision is a no-op and a correction reverses then re-applies.
--
-- RLS: booking_fundings keeps ENABLE + FORCE and its tenant policies; columns only.
ALTER TABLE booking_fundings ADD COLUMN attendance_event_id text NULL;
ALTER TABLE booking_fundings ADD COLUMN attendance_revision integer NULL;
ALTER TABLE booking_fundings ADD COLUMN applied_txn_id uuid NULL REFERENCES entitlement_txns (id);
CREATE INDEX booking_fundings_session_idx ON booking_fundings (tenant_id, session_id, athlete_id);
