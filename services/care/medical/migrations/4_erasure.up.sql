-- Tenant erasure (docs/policies/tenant-erasure.md): clearances stay append-only in a live
-- academy; the erasure path hard-deletes the whole medical record — special-category data kept
-- only while the academy exists to hold it. DELETE only, transaction-local `app.erasing`, row
-- tenant must be the transaction's (settings' 2_erasure.up.sql shape).
CREATE OR REPLACE FUNCTION clearances_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE'
     AND current_setting('app.erasing', true) = 'on'
     AND OLD.tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'clearances is append-only';
END $$;
