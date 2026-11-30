-- Tenant erasure (docs/policies/tenant-erasure.md): the athlete status history and lead
-- activity log stay append-only in a live academy, but the erasure path hard-deletes them —
-- personal data with no statutory carve-out. Same shape as settings' 2_erasure.up.sql: DELETE
-- only, the transaction-local `app.erasing` that only services/platform/service-kit/tenant-erasure.ts sets, and
-- the row's tenant must be the transaction's (RLS confines the statement anyway).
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
