-- attendance: per-athlete outcome events for commerce (spec 058 E.13).
-- `revision` is bumped each time a recorded mark's status changes; the outcome's event id is
-- hash(event_id, athlete_id, revision), so an offline replay maps to the same id.
-- `recorded_status` is the status last published (`attendance-recorded` / `attendance-corrected`);
-- NULL until the register is first submitted.

ALTER TABLE marks ADD COLUMN revision int NOT NULL DEFAULT 0;
ALTER TABLE marks ADD COLUMN recorded_status text NULL;

-- Registers submitted before this migration count as recorded: a later correction supersedes
-- revision 0 rather than recording every historic mark again.
SELECT set_config('app.bypass_rls', 'on', false);
UPDATE marks m SET recorded_status = m.status
  FROM registers r
  WHERE r.event_id = m.event_id AND r.state IN ('submitted', 'confirmed');
SELECT set_config('app.bypass_rls', '', false);
