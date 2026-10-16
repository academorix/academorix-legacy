-- Tenant erasure (docs/policies/tenant-erasure.md, ADR 0018). Safety's own history (pickup events, timeline marks, consents, access log) goes with the academy; safeguarding cases are sealed (below).
-- The append-only trigger functions are replaced (same names, so the existing triggers keep
-- calling them): UPDATE / DELETE / TRUNCATE are still refused, except a DELETE of a row of the
-- academy being erased, inside the transaction services/lib/tenant-erasure.ts opened with
-- `app.erasing_tenant` set to that academy (only after tenancy confirmed its 30-day grace period
-- is over). Generated from @academorix/db `erasableAppendOnlySql`.

CREATE OR REPLACE FUNCTION pickup_events_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF TG_LEVEL = 'ROW' AND OLD.tenant_id::text = current_setting('app.erasing_tenant', true) THEN RETURN OLD; END IF;
  END IF;
  RAISE EXCEPTION 'pickup_events is append-only';
END $$;

CREATE OR REPLACE FUNCTION timeline_marks_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF TG_LEVEL = 'ROW' AND OLD.tenant_id::text = current_setting('app.erasing_tenant', true) THEN RETURN OLD; END IF;
  END IF;
  RAISE EXCEPTION 'timeline_marks is append-only';
END $$;

CREATE OR REPLACE FUNCTION consents_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF TG_LEVEL = 'ROW' AND OLD.tenant_id::text = current_setting('app.erasing_tenant', true) THEN RETURN OLD; END IF;
  END IF;
  RAISE EXCEPTION 'consents is append-only';
END $$;

CREATE OR REPLACE FUNCTION access_log_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF TG_LEVEL = 'ROW' AND OLD.tenant_id::text = current_setting('app.erasing_tenant', true) THEN RETURN OLD; END IF;
  END IF;
  RAISE EXCEPTION 'access_log is append-only';
END $$;

-- Safeguarding cases are sealed, not deleted: kept (DSL-only RLS still applies; nobody can
-- enter the academy any more) until the child turns `safeguardingAge` or `yearsAfterClose`
-- years after the case closed, whichever is later (academy settings, floors 25 / 7).
ALTER TABLE safeguarding_cases
  ADD COLUMN sealed_until   timestamptz NULL,  -- erasure: when the sealed case may be deleted
  ADD COLUMN sealed_subject jsonb NULL;        -- erasure: the child's name + date of birth (special
                                               -- category), copied before the read model is deleted
