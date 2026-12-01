-- ACA-1912 (CTO ruling, 30 Nov): the put-back outbox for kit handed out at registration.
--
-- A decline or withdrawal must never be refused because commerce is down. So the decision no
-- longer calls commerce: it commits one row here in its own transaction (and a hand-out that finds
-- its request closed once its kit was taken commits one too). The `people-registration-kit-relay`
-- cron (`crm/registration-kit-outbox.ts`, every minute) then puts the kit back through commerce's
-- idempotent reversal (one `issue_reversed` movement per line, unique on the line it reverses),
-- under the row's own Idempotency-Key, so a retried or replayed row never reverses twice.
-- A failed attempt waits (30 s doubling, capped at an hour); the 10th failure, or a refusal no retry
-- can change, dead-letters the row and raises the ops alert (log code
-- `people.kit_reversal_dead_letter`, ids only).
--
-- Ids and codes only: the registration, the key, the deciding member's public user id (commerce
-- records the reversal as theirs), attempt counts and the last error CODE (never a message, a name
-- or what the kit was). Done rows are deleted 30 days after they finished; dead letters stay until
-- someone puts the kit back. Tenant-owned: RLS ENABLE + FORCE, tenant from `app.tenant_id`.
CREATE TABLE registration_kit_outbox (
  id               uuid        PRIMARY KEY,
  tenant_id        uuid        NOT NULL,
  registration_id  uuid        NOT NULL,                                  -- public id rgn_…
  phase            text        NOT NULL CHECK (phase IN ('decision', 'hand_out_raced')),
  key              text        NOT NULL CHECK (key ~ '^[A-Za-z0-9_.:-]{8,160}$'),
  actor_user_id    text        NOT NULL CHECK (length(actor_user_id) BETWEEN 1 AND 80), -- usr_…
  attempts         integer     NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  next_attempt_at  timestamptz NOT NULL,
  last_error_code  text        NULL CHECK (last_error_code IS NULL OR length(last_error_code) <= 64),
  reversed_lines   integer     NULL CHECK (reversed_lines IS NULL OR reversed_lines >= 0),
  done_at          timestamptz NULL,
  dead_lettered_at timestamptz NULL,
  created_at       timestamptz NOT NULL,
  updated_at       timestamptz NOT NULL,
  CONSTRAINT registration_kit_outbox_key_unique UNIQUE (tenant_id, key),
  CONSTRAINT registration_kit_outbox_one_end CHECK (done_at IS NULL OR dead_lettered_at IS NULL)
);
CREATE INDEX registration_kit_outbox_due_idx ON registration_kit_outbox (tenant_id, next_attempt_at)
  WHERE done_at IS NULL AND dead_lettered_at IS NULL;
CREATE INDEX registration_kit_outbox_registration_idx
  ON registration_kit_outbox (tenant_id, registration_id);
CREATE INDEX registration_kit_outbox_done_idx ON registration_kit_outbox (done_at)
  WHERE done_at IS NOT NULL;
ALTER TABLE registration_kit_outbox ENABLE ROW LEVEL SECURITY;
ALTER TABLE registration_kit_outbox FORCE ROW LEVEL SECURITY;
CREATE POLICY registration_kit_outbox_tenant_isolation ON registration_kit_outbox
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY registration_kit_outbox_migration_bypass ON registration_kit_outbox
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- The relay's index of academies with a row due now: tenant ids ONLY (no row, no key, no user),
-- read under the bypass policy for this one statement, the bypass turned off before it returns
-- (migration 19's pattern). The relay then enters each academy under its own RLS context
-- (`withTenant`). `search_path` is pinned because the function runs with the bypass on.
CREATE OR REPLACE FUNCTION registration_kit_outbox_due_tenants(max_tenants integer)
RETURNS SETOF uuid
LANGUAGE plpgsql
SET search_path = public, pg_temp AS $$
DECLARE
  ids uuid[];
BEGIN
  PERFORM set_config('app.bypass_rls', 'on', true);
  SELECT array_agg(t.tenant_id ORDER BY t.due) INTO ids FROM (
    SELECT o.tenant_id, min(o.next_attempt_at) AS due
      FROM registration_kit_outbox o
     WHERE o.done_at IS NULL AND o.dead_lettered_at IS NULL AND o.next_attempt_at <= now()
     GROUP BY o.tenant_id
     ORDER BY due
     LIMIT GREATEST(max_tenants, 0)
  ) t;
  PERFORM set_config('app.bypass_rls', '', true);
  RETURN QUERY SELECT unnest(COALESCE(ids, ARRAY[]::uuid[]));
END $$;

-- The relay's retention: delete rows that finished more than `max_days` ago (all academies) under
-- the bypass policy for this one statement, and answer the count only. Dead letters are kept.
CREATE OR REPLACE FUNCTION purge_done_registration_kit_outbox(max_days integer) RETURNS integer
LANGUAGE plpgsql
SET search_path = public, pg_temp AS $$
DECLARE
  n integer;
BEGIN
  PERFORM set_config('app.bypass_rls', 'on', true);
  DELETE FROM registration_kit_outbox
   WHERE done_at IS NOT NULL AND done_at < now() - make_interval(days => GREATEST(max_days, 1));
  GET DIAGNOSTICS n = ROW_COUNT;
  PERFORM set_config('app.bypass_rls', '', true);
  RETURN n;
END $$;
