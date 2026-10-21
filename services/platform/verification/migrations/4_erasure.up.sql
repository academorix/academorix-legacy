-- Tenant erasure (docs/policies/tenant-erasure.md): a review decision is never edited, but the
-- erasure path hard-deletes the erased academy's rows — reviewer notes and subject appeals are
-- personal data with no carve-out once the academy is gone. DELETE only, transaction-local
-- `app.erasing`, row tenant must be the transaction's (settings' 2_erasure.up.sql shape).
CREATE OR REPLACE FUNCTION verification_reviews_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE'
     AND current_setting('app.erasing', true) = 'on'
     AND OLD.tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'verification_reviews is append-only';
END $$;
