-- Tenant erasure (docs/policies/tenant-erasure.md): the status-change and lead-activity
-- histories stay append-only, except that the erasure handler (erasure.ts) may DELETE the
-- erasing academy's own rows. It sets `app.erasing` for its transaction only; RLS still confines
-- the DELETE to `app.tenant_id`. UPDATE and TRUNCATE stay refused.
CREATE OR REPLACE FUNCTION athlete_status_changes_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE'
     AND current_setting('app.erasing', true) = 'on'
     AND OLD.tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'athlete_status_changes is append-only';
END $$;

CREATE OR REPLACE FUNCTION lead_activities_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE'
     AND current_setting('app.erasing', true) = 'on'
     AND OLD.tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'lead_activities is append-only';
END $$;
