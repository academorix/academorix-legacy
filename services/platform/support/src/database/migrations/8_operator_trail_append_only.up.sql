-- Ops auth hardening, review fix: the operator trail is evidence of who did what with platform
-- power, so the database refuses to change or remove it, like override_history and
-- platform_change_history (config migration 2). Rows are only ever inserted:
--   operator_tenant_log       operator notes and every operator action (with reason, before / after)
--   operator_roster_changes   every roster change (who got which capabilities, by whom, why)
-- Checked first: nothing updates or deletes these rows. Tenant erasure deletes only the RLS
-- tables and the two impersonation tables (erasure.ts); neither trail table is touched, and no
-- retention job purges them. The roster itself (`operator_roster`) stays a normal table.
-- No data is inserted or changed here.
CREATE OR REPLACE FUNCTION operator_trail_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION '% is append-only', TG_TABLE_NAME; END $$;

CREATE TRIGGER operator_tenant_log_no_update BEFORE UPDATE OR DELETE ON operator_tenant_log
  FOR EACH ROW EXECUTE FUNCTION operator_trail_append_only();
CREATE TRIGGER operator_tenant_log_no_truncate BEFORE TRUNCATE ON operator_tenant_log
  FOR EACH STATEMENT EXECUTE FUNCTION operator_trail_append_only();

CREATE TRIGGER operator_roster_changes_no_update BEFORE UPDATE OR DELETE ON operator_roster_changes
  FOR EACH ROW EXECUTE FUNCTION operator_trail_append_only();
CREATE TRIGGER operator_roster_changes_no_truncate BEFORE TRUNCATE ON operator_roster_changes
  FOR EACH STATEMENT EXECUTE FUNCTION operator_trail_append_only();
