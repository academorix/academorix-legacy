-- Family invites (spec 052, TASKLIST 4.2 / 4.3 / 4.6). Additive.
--
-- A guardian link grants family access only once it is `active`: a staff-typed address is
-- `pending_claim` until the person behind it accepts the invite; a family's own request is
-- `pending_confirmation` until the address is verified; staff can `suspend` a link.
-- Backfill: every existing link is `active` — 4.1 already gates those rows on identity's
-- membership (an unverified guardian's membership stays `pending`), so nothing widens.
ALTER TABLE guardian_links ADD COLUMN status text NOT NULL DEFAULT 'active'
  CHECK (status IN ('pending_claim', 'pending_confirmation', 'active', 'suspended'));
ALTER TABLE guardian_links ALTER COLUMN status DROP DEFAULT;
CREATE INDEX guardian_links_status_idx ON guardian_links (tenant_id, user_id, status);

-- One invite to claim one or more children (PII: the address). Only the token's SHA-256 is
-- stored; the raw token lives in the email / the paper slip only.
CREATE TABLE family_invites (
  id               uuid PRIMARY KEY,               -- public id fin_…
  tenant_id        uuid NOT NULL,
  kind             text NOT NULL CHECK (kind IN ('guardian', 'athlete_self')),
  athlete_ids      uuid[] NOT NULL,                -- the children this invite claims
  guardian_user_id uuid NOT NULL,                  -- the identity account behind the address
  guardian_email   text NOT NULL,                  -- PII: where the invite went
  channel          text NOT NULL CHECK (channel IN ('email', 'paper')),
  token_hash       text NOT NULL,                  -- sha-256 hex of the token; never the token
  expires_at       timestamptz NOT NULL,           -- created / resent + 7 days (set by invites.ts)
  status           text NOT NULL CHECK (status IN ('sent', 'accepted', 'revoked', 'expired')),
  resend_count     integer NOT NULL,               -- resends on resend_day (rate limit)
  resend_day       date NULL,                      -- the day resend_count counts
  paper_reason     text NULL,                      -- paper-form mode: why staff confirmed at the desk
  created_by       uuid NULL,
  created_at       timestamptz NOT NULL,
  updated_at       timestamptz NOT NULL,
  accepted_at      timestamptz NULL,
  revoked_at       timestamptz NULL
);
CREATE UNIQUE INDEX family_invites_token_idx ON family_invites (token_hash);
CREATE INDEX family_invites_guardian_idx ON family_invites (tenant_id, guardian_user_id, status);
CREATE INDEX IF NOT EXISTS family_invites_tenant_idx ON family_invites (tenant_id);
ALTER TABLE family_invites ENABLE ROW LEVEL SECURITY;
ALTER TABLE family_invites FORCE ROW LEVEL SECURITY;
CREATE POLICY family_invites_tenant_isolation ON family_invites
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY family_invites_migration_bypass ON family_invites
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- Global by design (ids only, no PII): which academy holds an invite for which user, so a
-- signed-in invitee with no membership yet can list and accept theirs (`/people/invites/mine`).
-- Every detail is read from family_invites inside withTenant.
CREATE TABLE family_invite_inbox (
  invite_id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  user_id   uuid NOT NULL
);
CREATE INDEX family_invite_inbox_user_idx ON family_invite_inbox (user_id);
