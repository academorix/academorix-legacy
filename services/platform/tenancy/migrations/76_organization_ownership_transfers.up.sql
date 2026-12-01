-- Organizations: ownership transfers (ACA-2774; tenancy org-ownership-transfer.ts). An owner of an
-- Numbered 76 (ACA-2763 r2: 74 in s1; above the apps-store re-cut's tenancy 75 in the landing chain).
-- organization offers it to one of its admins; nothing changes until that person accepts from
-- their own session. The offer lapses after 7 days (`expires_at`, read from the clock; a later
-- offer marks it `expired`). One open offer per organization (the partial unique index).
--
--   from_user_id  the owner who offered it (identity user id, `usr_…`, as account_members.user_id)
--   to_user_id    the organization admin offered it
--   afterwards    admin: the offerer stays an admin | leave: they leave the organization
--   status        pending | accepted | declined | cancelled | expired
--
-- Global by design like account_members (no tenant_id, no RLS): an organization spans academies,
-- so the boundary is code. Every read and write filters on an organization the caller belongs to
-- (and, for a decision, on the caller's own user id); tenancy is the only reader and writer.
-- Ids only: no name, address or reason. Number 76: tenancy 71-75 are taken by other branches.

CREATE TABLE organization_ownership_transfers (
  id           uuid PRIMARY KEY,                  -- UUIDv7; public id otr_…
  account_id   uuid NOT NULL REFERENCES accounts (id),
  from_user_id text NOT NULL,
  to_user_id   text NOT NULL,
  afterwards   text NOT NULL CHECK (afterwards IN ('admin', 'leave')),
  status       text NOT NULL DEFAULT 'pending'
               CHECK (status IN ('pending', 'accepted', 'declined', 'cancelled', 'expired')),
  created_at   timestamptz NOT NULL,
  expires_at   timestamptz NOT NULL,
  decided_at   timestamptz NULL,
  CONSTRAINT organization_ownership_transfers_not_self CHECK (from_user_id <> to_user_id)
);
CREATE UNIQUE INDEX organization_ownership_transfers_one_open_idx
  ON organization_ownership_transfers (account_id) WHERE status = 'pending';
CREATE INDEX organization_ownership_transfers_account_idx
  ON organization_ownership_transfers (account_id, created_at DESC);
