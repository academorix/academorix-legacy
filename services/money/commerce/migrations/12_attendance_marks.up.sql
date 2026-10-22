-- Row 15.54 (spec 058 E.44): a small local read model of attendance.attendance-submitted, so plan
-- recommendations can count sessions attended per month without a synchronous call into
-- attendance. One row per (register, athlete): a resubmitted or confirmed register overwrites its
-- marks, never double-counts. Statuses only — no names, notes or RSVP.
CREATE TABLE attendance_marks (
  tenant_id   uuid NOT NULL,
  event_id    uuid NOT NULL,                  -- the register's session (event)
  athlete_id  uuid NOT NULL,
  month       date NOT NULL,                  -- first day of the month the register was submitted
  attended    boolean NOT NULL,               -- present or late
  updated_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, event_id, athlete_id)
);
CREATE INDEX IF NOT EXISTS attendance_marks_athlete_idx ON attendance_marks (tenant_id, athlete_id, month);
ALTER TABLE attendance_marks ENABLE ROW LEVEL SECURITY;
ALTER TABLE attendance_marks FORCE ROW LEVEL SECURITY;
CREATE POLICY attendance_marks_tenant_isolation ON attendance_marks
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY attendance_marks_migration_bypass ON attendance_marks
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
