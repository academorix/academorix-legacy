-- person-registry: the Academorix ID. Platform-level and deliberately OUTSIDE every tenant, so
-- no table here has tenant RLS — access is enforced in code (caller's AuthData + the family's
-- consent). Data minimisation: no name, no contact, nothing medical or safeguarding.

CREATE TABLE persons (
  id               text PRIMARY KEY,               -- per_XXXXXXXXXXXX (what families read out)
  dob_hash         text NOT NULL,                  -- SHA-256("academorix-dob:v1:<id>:<YYYY-MM-DD>")
  home_tenant_id   uuid NOT NULL,                  -- ten_… the academy holding the record
  home_athlete_id  uuid NOT NULL,                  -- ath_… the record there (a pointer, no copy)
  created_at       timestamptz NOT NULL
);
CREATE UNIQUE INDEX persons_home_key ON persons (home_tenant_id, home_athlete_id);

CREATE TABLE link_requests (
  id                     uuid PRIMARY KEY,         -- plk_…
  person_id              text NOT NULL REFERENCES persons (id),
  requester_tenant_id    uuid NOT NULL,
  requester_tenant_name  text NOT NULL,            -- shown to the family verbatim
  requested_by           uuid NOT NULL,            -- usr_…
  requester_athlete_id   uuid NULL,
  requested_fields       text[] NOT NULL,          -- SHARE_FIELDS subset (never medical / safeguarding)
  purpose                text NOT NULL,
  status                 text NOT NULL,            -- pending | approved | declined | withdrawn | revoked | expired
  granted_fields         text[] NOT NULL DEFAULT '{}',
  created_at             timestamptz NOT NULL,
  expires_at             timestamptz NOT NULL,     -- created + 14 days (pending only)
  decided_at             timestamptz NULL,
  decided_by             uuid NULL,
  ended_at               timestamptz NULL,
  ended_by               uuid NULL,
  version                int NOT NULL
);
CREATE INDEX link_requests_person_idx ON link_requests (person_id);
CREATE INDEX link_requests_requester_idx ON link_requests (requester_tenant_id, created_at DESC);
CREATE INDEX link_requests_pending_idx ON link_requests (expires_at) WHERE status = 'pending';

-- Every lookup, including refused ones. The queried id is kept as a hint (last 4) only.
CREATE TABLE lookup_log (
  id             uuid PRIMARY KEY,
  tenant_id      uuid NOT NULL,
  user_id        uuid NOT NULL,
  queried_hint   text NOT NULL,                    -- "…F3K9" or "invalid"
  found          boolean NOT NULL,
  limited        boolean NOT NULL,
  at             timestamptz NOT NULL
);
CREATE INDEX lookup_log_caller_idx ON lookup_log (tenant_id, user_id, at DESC);
