-- Tenant erasure (docs/policies/tenant-erasure.md, ADR 0018). The ledger is KEPT for the statutory period (anonymised: account names pseudonymised, memo and actor cleared — the only columns an erasure may rewrite) and deleted when that period ends.
-- The append-only trigger functions are replaced (same names, so the existing triggers keep
-- calling them): UPDATE / DELETE / TRUNCATE are still refused, except a DELETE of a row of the
-- academy being erased, inside the transaction services/lib/tenant-erasure.ts opened with
-- `app.erasing_tenant` set to that academy (only after tenancy confirmed its 30-day grace period
-- is over). Generated from @academorix/db `erasableAppendOnlySql`.

CREATE OR REPLACE FUNCTION ledger_transactions_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF TG_LEVEL = 'ROW' AND OLD.tenant_id::text = current_setting('app.erasing_tenant', true) THEN RETURN OLD; END IF;
  ELSIF TG_OP = 'UPDATE' THEN
    IF TG_LEVEL = 'ROW' AND OLD.tenant_id::text = current_setting('app.erasing_tenant', true) AND (to_jsonb(NEW) - ARRAY['memo', 'actor_user_id']::text[]) = (to_jsonb(OLD) - ARRAY['memo', 'actor_user_id']::text[]) THEN RETURN NEW; END IF;
  END IF;
  RAISE EXCEPTION 'ledger_transactions is append-only';
END $$;

CREATE OR REPLACE FUNCTION ledger_entries_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF TG_LEVEL = 'ROW' AND OLD.tenant_id::text = current_setting('app.erasing_tenant', true) THEN RETURN OLD; END IF;
  ELSIF TG_OP = 'UPDATE' THEN
    IF TG_LEVEL = 'ROW' AND OLD.tenant_id::text = current_setting('app.erasing_tenant', true) AND (to_jsonb(NEW) - ARRAY['account']::text[]) = (to_jsonb(OLD) - ARRAY['account']::text[]) THEN RETURN NEW; END IF;
  END IF;
  RAISE EXCEPTION 'ledger_entries is append-only';
END $$;

CREATE OR REPLACE FUNCTION credit_allocations_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF TG_LEVEL = 'ROW' AND OLD.tenant_id::text = current_setting('app.erasing_tenant', true) THEN RETURN OLD; END IF;
  END IF;
  RAISE EXCEPTION 'credit_allocations is append-only';
END $$;
