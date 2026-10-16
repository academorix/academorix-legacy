-- Tenant erasure (docs/policies/tenant-erasure.md, ADR 0018). The audit log is KEPT until each event's own retention (`event.retainUntil`) — a DELETE is refused before that date even during an erasure.
-- The append-only trigger functions are replaced (same names, so the existing triggers keep
-- calling them): UPDATE / DELETE / TRUNCATE are still refused, except a DELETE of a row of the
-- academy being erased, inside the transaction services/lib/tenant-erasure.ts opened with
-- `app.erasing_tenant` set to that academy (only after tenancy confirmed its 30-day grace period
-- is over). Generated from @academorix/db `erasableAppendOnlySql`.

CREATE OR REPLACE FUNCTION audit_events_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF TG_LEVEL = 'ROW' AND OLD.tenant_id::text = current_setting('app.erasing_tenant', true) AND ((OLD.event->>'retainUntil')::timestamptz < now()) THEN RETURN OLD; END IF;
  END IF;
  RAISE EXCEPTION 'audit_events is append-only';
END $$;
