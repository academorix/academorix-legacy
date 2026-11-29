-- Scheduled publishing reads only the academies that have one due (finding 87, wave 16). Number 40.
--
-- The minute cron used to walk every known academy and look for a due schedule in each. Now it
-- reads `site_schedule_due`: one row per academy that has a schedule waiting, with its time, kept
-- in step with `site_publish_schedules` by a trigger on every write path (set, move, include,
-- cancel, restore, run, fail, erase). Global by design like `known_tenants`: ids and a time only,
-- no PII, no RLS; the runner still takes the academy's own row under its RLS, claimed `FOR UPDATE
-- SKIP LOCKED`, so a stale row costs one empty look and nothing else. The partial unique index
-- `site_publish_schedules_one_waiting` guarantees at most one waiting schedule per academy.
CREATE TABLE site_schedule_due (
  tenant_id uuid PRIMARY KEY,
  run_at    timestamptz NOT NULL
);
CREATE INDEX site_schedule_due_run_idx ON site_schedule_due (run_at, tenant_id);

CREATE FUNCTION site_schedule_due_sync() RETURNS trigger AS $$
BEGIN
  IF TG_OP IN ('UPDATE', 'DELETE') AND OLD.status = 'scheduled'
     AND (TG_OP = 'DELETE' OR NEW.status <> 'scheduled') THEN
    DELETE FROM site_schedule_due WHERE tenant_id = OLD.tenant_id;
  END IF;
  IF TG_OP IN ('INSERT', 'UPDATE') AND NEW.status = 'scheduled' THEN
    INSERT INTO site_schedule_due (tenant_id, run_at) VALUES (NEW.tenant_id, NEW.run_at)
    ON CONFLICT (tenant_id) DO UPDATE SET run_at = EXCLUDED.run_at;
  END IF;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER site_publish_schedules_due
  AFTER INSERT OR UPDATE OF status, run_at OR DELETE ON site_publish_schedules
  FOR EACH ROW EXECUTE FUNCTION site_schedule_due_sync();

-- Backfill what is waiting now (site_publish_schedules is under FORCE RLS: the migration-bypass
-- clause, switched off again).
SELECT set_config('app.bypass_rls', 'on', false);
INSERT INTO site_schedule_due (tenant_id, run_at)
SELECT tenant_id, run_at FROM site_publish_schedules WHERE status = 'scheduled'
ON CONFLICT (tenant_id) DO NOTHING;
SELECT set_config('app.bypass_rls', '', false);
