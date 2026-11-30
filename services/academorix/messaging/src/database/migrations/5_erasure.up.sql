-- Tenant erasure (docs/policies/tenant-erasure.md): in a live academy a message is kept until
-- `retain_until` (safeguarding evidence: 7 years a minor's thread, 2 otherwise); once the
-- academy itself is erased the messages go with it — the erasure path deletes them whatever the
-- retention says. Messages stay never-edited: the exception admits DELETE only, keyed on the
-- transaction-local `app.erasing` that only services/platform/service-kit/tenant-erasure.ts sets, and the row's
-- tenant must be the transaction's.
CREATE OR REPLACE FUNCTION messages_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN RAISE EXCEPTION 'messages are never edited'; END IF;
  IF current_setting('app.erasing', true) = 'on'
     AND OLD.tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid THEN
    RETURN OLD;
  END IF;
  IF OLD.retain_until > now() THEN RAISE EXCEPTION 'messages are kept until retain_until'; END IF;
  RETURN OLD;
END $$;
