-- Tenant erasure (docs/policies/tenant-erasure.md): the gate log, timeline, consent decisions
-- and access log stay append-only in a live academy (safety evidence), but the erasure path
-- hard-deletes them — they are operational / personal data. `safeguarding_cases` is NOT here:
-- it stays sealed until its own retention (the child turns 25 or 7 years after close). Same
-- shape as settings' 2_erasure.up.sql: DELETE only, transaction-local `app.erasing`, row tenant
-- must be the transaction's.
CREATE OR REPLACE FUNCTION pickup_events_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE'
     AND current_setting('app.erasing', true) = 'on'
     AND OLD.tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'pickup_events is append-only';
END $$;

CREATE OR REPLACE FUNCTION timeline_marks_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE'
     AND current_setting('app.erasing', true) = 'on'
     AND OLD.tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'timeline_marks is append-only';
END $$;

CREATE OR REPLACE FUNCTION consents_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE'
     AND current_setting('app.erasing', true) = 'on'
     AND OLD.tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'consents is append-only';
END $$;

CREATE OR REPLACE FUNCTION access_log_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE'
     AND current_setting('app.erasing', true) = 'on'
     AND OLD.tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'access_log is append-only';
END $$;
