-- ACA-1912 follow-ups (CTO rulings, 30 Nov): the kit put-back's guard row, what people knows about
-- a registration's kit, and the academy of a put-back for the operator's retry.
--
-- 1. The hand-out's guard. A hand-out arms one outbox row (phase `hand_out_guard`) in the same
--    transaction that marks the registration's kit as attempted, BEFORE commerce takes stock, and
--    removes it once commerce answered (or stages its own put-back when the request closed
--    meanwhile). A hand-out that fails between commerce's commit and that settle therefore still
--    leaves a row: the relay runs it after its hold (15 minutes) and puts the kit back if the
--    request is closed by then (a decline relayed in between found nothing to return).
ALTER TABLE registration_kit_outbox DROP CONSTRAINT registration_kit_outbox_phase_check;
ALTER TABLE registration_kit_outbox ADD CONSTRAINT registration_kit_outbox_phase_check
  CHECK (phase IN ('decision', 'hand_out_raced', 'hand_out_guard'));

-- 2. What people knows about a registration's kit (`crm/registration-kit-rules.ts`, KitState):
--    `none` no hand-out was ever started, `attempted` one was, `issued` commerce answered one with
--    kit; NULL is "not decided yet" (unknown) and is never read as issued. The column's default
--    stays NULL (CTO ruling, 30 Nov): existing registrations stay NULL (kit could be handed out
--    before this column existed), and every create path sets `none` explicitly
--    (`KIT_STATE_ON_CREATE`), so a writer that forgets to decide leaves the safe unknown, never a
--    `none` it did not know. A decline or withdrawal skips its put-back row only on `none`; NULL
--    still stages one.
ALTER TABLE registrations ADD COLUMN kit_state text NULL DEFAULT NULL
  CHECK (kit_state IS NULL OR kit_state IN ('none', 'attempted', 'issued'));

-- 3. The operator's retry of a dead-lettered put-back names the registration only (an operator
--    is in no academy). This answers the academy holding that registration's put-back rows: one
--    tenant id ONLY (no row, key or user), read under the bypass policy for this one statement and
--    the bypass turned off before it returns (migration 25's pattern). The retry then enters that
--    academy under its own RLS context (`withTenant`).
CREATE OR REPLACE FUNCTION registration_kit_outbox_tenant_of(registration uuid) RETURNS uuid
LANGUAGE plpgsql
SET search_path = public, pg_temp AS $$
DECLARE
  found uuid;
BEGIN
  PERFORM set_config('app.bypass_rls', 'on', true);
  SELECT o.tenant_id INTO found FROM registration_kit_outbox o
   WHERE o.registration_id = registration
   ORDER BY o.created_at
   LIMIT 1;
  PERFORM set_config('app.bypass_rls', '', true);
  RETURN found;
END $$;
