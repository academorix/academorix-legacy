-- Tenant erasure (docs/policies/tenant-erasure.md): value_history stays append-only, except
-- that the erasure handler (erasure.ts) may DELETE the erasing academy's own rows. It sets
-- `app.erasing` for its transaction only; RLS still confines the DELETE to `app.tenant_id`.
CREATE OR REPLACE FUNCTION value_history_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE'
     AND current_setting('app.erasing', true) = 'on'
     AND OLD.tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'value_history is append-only';
END $$;
