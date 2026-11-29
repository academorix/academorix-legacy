-- ACA-505: the operator trail also keeps platform-wide operator actions (release policy, global
-- flags, the platform banner, roster changes are in operator_roster_changes) with no academy:
-- tenant_id is NULL for those rows. Same access as before: operator routes only.
ALTER TABLE operator_tenant_log ALTER COLUMN tenant_id DROP NOT NULL;
CREATE INDEX IF NOT EXISTS operator_tenant_log_created_idx
  ON operator_tenant_log (created_at DESC);
