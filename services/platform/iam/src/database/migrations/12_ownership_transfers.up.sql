-- iam: academy ownership transfers (ACA-2774; services/platform/iam/src/modules/grants/actions/ownership-transfer.ts).
-- Numbered 12 (ACA-2763 r2: 9 in s1; above the DSL stack's iam 10 and 11 in the landing chain).
-- An owner offers the academy to an admin; nothing changes until that person accepts from their own
-- session. The offer lapses after 7 days (`expires_at`, read from the clock; a later offer marks it
-- `expired`). One open offer per academy (the partial unique index).
--
--   from_user_id  the owner who offered it (identity user)
--   to_user_id    the admin offered it (identity user)
--   afterwards    admin: the offerer keeps admin | leave: every role they hold here directly goes
--   status        pending | accepted | declined | cancelled | expired
--
-- Ids only: no name, address or reason. Number 12: iam 9-11 are taken by the DSL branches.
-- Tenant isolation: RLS ENABLE + FORCE, policy on app.tenant_id.

CREATE TABLE ownership_transfers (
  id           uuid PRIMARY KEY,                  -- UUIDv7; public id otr_…
  tenant_id    uuid NOT NULL,
  from_user_id uuid NOT NULL,
  to_user_id   uuid NOT NULL,
  afterwards   text NOT NULL CHECK (afterwards IN ('admin', 'leave')),
  status       text NOT NULL DEFAULT 'pending'
               CHECK (status IN ('pending', 'accepted', 'declined', 'cancelled', 'expired')),
  created_at   timestamptz NOT NULL,
  expires_at   timestamptz NOT NULL,
  decided_at   timestamptz NULL,
  CONSTRAINT ownership_transfers_not_self CHECK (from_user_id <> to_user_id)
);
CREATE UNIQUE INDEX ownership_transfers_one_open_idx ON ownership_transfers (tenant_id)
  WHERE status = 'pending';
CREATE INDEX ownership_transfers_tenant_idx ON ownership_transfers (tenant_id, created_at DESC);
ALTER TABLE ownership_transfers ENABLE ROW LEVEL SECURITY;
ALTER TABLE ownership_transfers FORCE ROW LEVEL SECURITY;
CREATE POLICY ownership_transfers_tenant_isolation ON ownership_transfers
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY ownership_transfers_migration_bypass ON ownership_transfers
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
