-- forms (row 12.37, ADR 0027): which published form each submission target uses. The academy picks
-- it in Settings → Forms; no row = the target asks no extra questions.
--
-- Tenant-owned (RLS ENABLE + FORCE, policy on app.tenant_id, migration bypass clause):
--   form_assignments

CREATE TABLE form_assignments (
  tenant_id   uuid NOT NULL,
  target      text NOT NULL,                       -- closed list in domain.ts
  form_key    text NOT NULL,
  updated_by  uuid NOT NULL,                       -- usr_…
  updated_at  timestamptz NOT NULL,
  PRIMARY KEY (tenant_id, target)
);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['form_assignments'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format($p$CREATE POLICY %I ON %I
      USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
      WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)$p$, t || '_tenant_isolation', t);
    EXECUTE format($p$CREATE POLICY %I ON %I
      USING (current_setting('app.bypass_rls', true) = 'on')
      WITH CHECK (current_setting('app.bypass_rls', true) = 'on')$p$, t || '_migration_bypass', t);
  END LOOP;
END $$;
