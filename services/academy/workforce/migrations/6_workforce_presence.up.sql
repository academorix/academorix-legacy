-- workforce: presence proof (ACA-1975, CTO decision 26 Nov; docs/presence-proof.md). Tenant-owned (RLS ENABLE + FORCE, policy on
-- app.tenant_id, migration bypass).
--
-- workforce_presence_challenges: one one-time challenge sent to a person's ACTIVE bound phone (W5): 32 random bytes, a purpose and
-- an optional subject (an inspection handshake id), 60 seconds to live, answered once (`used_at`). Deleted with the person.
--
-- workforce_presence_proofs: what the server keeps of an answer: a yes / no (`verified`), the device id, the purpose, the subject and
-- the server's time; or a manager's manual entry (method `manual`, never a yes, with their reason). Spent once (`spent_at`,
-- `spent_ref` = the clock event or the visit it proved). NEVER kept: the signature, any biometric value or result, a coordinate.
-- The device and challenge ids are plain ids, not foreign keys: a proof outlives an erased person's phone and challenge, as the
-- academy's hours record does.

CREATE TABLE workforce_presence_challenges (
  id              uuid PRIMARY KEY,                 -- wpc_…
  tenant_id       uuid NOT NULL,
  staff_id        uuid NOT NULL,                    -- usr_…, the person whose phone answers
  device_id       uuid NOT NULL,                    -- wdv_…, their active phone when it was sent
  purpose         text NOT NULL,
  subject         text NULL,                        -- a public id (the inspection handshake), or none
  nonce           text NOT NULL,                    -- 32 random bytes, base64url
  expires_at      timestamptz NOT NULL,
  used_at         timestamptz NULL,
  created_at      timestamptz NOT NULL,
  CONSTRAINT workforce_presence_challenges_purpose_chk
    CHECK (purpose IN ('clock_in', 'clock_out', 'inspection_visit')),
  CONSTRAINT workforce_presence_challenges_subject_chk
    CHECK (subject IS NULL OR char_length(subject) BETWEEN 1 AND 64),
  CONSTRAINT workforce_presence_challenges_window_chk CHECK (expires_at > created_at)
);
CREATE INDEX workforce_presence_challenges_tenant_idx ON workforce_presence_challenges (tenant_id);
CREATE INDEX workforce_presence_challenges_staff_idx
  ON workforce_presence_challenges (tenant_id, staff_id, expires_at);

ALTER TABLE workforce_presence_challenges ENABLE ROW LEVEL SECURITY;
ALTER TABLE workforce_presence_challenges FORCE ROW LEVEL SECURITY;
CREATE POLICY workforce_presence_challenges_tenant_isolation ON workforce_presence_challenges
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY workforce_presence_challenges_migration_bypass ON workforce_presence_challenges
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

CREATE TABLE workforce_presence_proofs (
  id              uuid PRIMARY KEY,                 -- wpp_…
  tenant_id       uuid NOT NULL,
  staff_id        uuid NULL,                        -- usr_…, whose presence; cleared on account erasure
  method          text NOT NULL,                    -- device | manual
  verified        boolean NOT NULL,                 -- the yes / no; a manual entry is never a yes
  device_id       uuid NULL,                        -- wdv_…, the phone that answered (method device)
  challenge_id    uuid NULL,                        -- wpc_…, the challenge answered (method device)
  purpose         text NOT NULL,
  subject         text NULL,
  at              timestamptz NOT NULL,             -- the server's time
  recorded_by     uuid NULL,                        -- usr_…, the manager (method manual); cleared on account erasure
  reason          text NULL,                        -- the manager's words (method manual); cleared on account erasure
  spent_at        timestamptz NULL,
  spent_ref       text NULL,                        -- the public id of what it proved (wck_… or the subject)
  created_at      timestamptz NOT NULL,
  CONSTRAINT workforce_presence_proofs_method_chk CHECK (method IN ('device', 'manual')),
  CONSTRAINT workforce_presence_proofs_purpose_chk
    CHECK (purpose IN ('clock_in', 'clock_out', 'inspection_visit')),
  CONSTRAINT workforce_presence_proofs_subject_chk
    CHECK (subject IS NULL OR char_length(subject) BETWEEN 1 AND 64),
  CONSTRAINT workforce_presence_proofs_manual_chk
    CHECK (method = 'device' OR (verified = false AND device_id IS NULL AND challenge_id IS NULL)),
  CONSTRAINT workforce_presence_proofs_device_chk
    CHECK (method = 'manual' OR (device_id IS NOT NULL AND recorded_by IS NULL AND reason IS NULL)),
  CONSTRAINT workforce_presence_proofs_reason_chk
    CHECK (reason IS NULL OR char_length(reason) BETWEEN 10 AND 500),
  CONSTRAINT workforce_presence_proofs_spent_chk CHECK ((spent_at IS NULL) = (spent_ref IS NULL))
);
CREATE INDEX workforce_presence_proofs_tenant_idx ON workforce_presence_proofs (tenant_id);
CREATE INDEX workforce_presence_proofs_staff_idx ON workforce_presence_proofs (tenant_id, staff_id, at);
CREATE UNIQUE INDEX workforce_presence_proofs_one_answer_uq
  ON workforce_presence_proofs (tenant_id, challenge_id) WHERE challenge_id IS NOT NULL;

ALTER TABLE workforce_presence_proofs ENABLE ROW LEVEL SECURITY;
ALTER TABLE workforce_presence_proofs FORCE ROW LEVEL SECURITY;
CREATE POLICY workforce_presence_proofs_tenant_isolation ON workforce_presence_proofs
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY workforce_presence_proofs_migration_bypass ON workforce_presence_proofs
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- Member account erasure must also find the academies that hold a challenge or proof of this person (same function as migrations 1,
-- 2 and 4, two more unions: tenant ids only, bypass on for this single statement and off before it returns).
CREATE OR REPLACE FUNCTION workforce_tenants_of_user(uid uuid) RETURNS SETOF uuid
LANGUAGE plpgsql
SET search_path = public, pg_temp AS $$
DECLARE
  ids uuid[];
BEGIN
  PERFORM set_config('app.bypass_rls', 'on', true);
  SELECT array_agg(DISTINCT t.tenant_id) INTO ids FROM (
    SELECT tenant_id FROM workforce_assignments WHERE staff_id = uid OR assigned_by = uid
    UNION SELECT tenant_id FROM workforce_swaps
           WHERE from_staff_id = uid OR to_staff_id = uid OR responded_by = uid OR decided_by = uid
    UNION SELECT tenant_id FROM workforce_availability WHERE staff_id = uid
    UNION SELECT tenant_id FROM workforce_leave_requests WHERE staff_id = uid OR decided_by = uid
    UNION SELECT tenant_id FROM workforce_leave_balances WHERE staff_id = uid OR set_by = uid
    UNION SELECT tenant_id FROM workforce_clock_events WHERE staff_id = uid OR entered_by = uid
    UNION SELECT tenant_id FROM workforce_tasks WHERE staff_id = uid OR done_by = uid
    UNION SELECT tenant_id FROM workforce_devices WHERE staff_id = uid OR decided_by = uid
    UNION SELECT tenant_id FROM workforce_presence_challenges WHERE staff_id = uid
    UNION SELECT tenant_id FROM workforce_presence_proofs WHERE staff_id = uid OR recorded_by = uid
  ) t;
  PERFORM set_config('app.bypass_rls', '', true);
  RETURN QUERY SELECT unnest(COALESCE(ids, ARRAY[]::uuid[]));
END $$;
