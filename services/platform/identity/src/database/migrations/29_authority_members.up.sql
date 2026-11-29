-- Sign-in by realm, step c (docs/plans/signin-by-realm-2026-11-16.md): Oversight officials.
--
-- An authority (tenancy `authorities`) is a realm, not a tenant: it holds no academy data, so its
-- members are not academy memberships and there is no app.tenant_id to scope them by. Both tables
-- are global by design, like `account_members` (ADR 0030), and enforced in code
-- (authority-members.ts): a person reads their own rows; an authority's administrators read and
-- change that authority's rows only, through an authority principal on that authority's host.
--
-- authority_members: one row per (authority, person). `role` is the Oversight contract's
-- OfficialRole; reach is all of the jurisdiction or chosen offices / areas (and optionally sports);
-- `is_admin` may invite and manage officials. `source`: how the row came (invitation, single
-- sign-on just in time, SCIM).
CREATE TABLE authority_members (
  authority_id uuid NOT NULL,                     -- tenancy authorities.id (aut_…)
  user_id      text NOT NULL,                     -- usr_…
  role         text NOT NULL CHECK (role IN ('chairman', 'head_of_licensing', 'inspector',
                 'safeguarding_lead', 'analyst', 'technical_director', 'call_centre', 'auditor')),
  is_admin     boolean NOT NULL DEFAULT false,
  all_reach    boolean NOT NULL DEFAULT false,
  office_ids   text[] NOT NULL DEFAULT '{}',
  area_ids     text[] NOT NULL DEFAULT '{}',
  sports       text[] NULL,                        -- null = every sport
  status       text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended')),
  source       text NOT NULL DEFAULT 'invite' CHECK (source IN ('invite', 'sso', 'scim', 'ops')),
  invited_by   text NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (authority_id, user_id),
  CHECK (all_reach OR cardinality(office_ids) + cardinality(area_ids) > 0)
);
CREATE INDEX authority_members_user ON authority_members (user_id);

-- authority_invitations: the token and the address are stored as SHA-256 only; the address's
-- domain is kept to show "an invitation for an address at example.gov" and to apply the
-- authority's invitation domain rule. Single use, expiring.
CREATE TABLE authority_invitations (
  id           uuid PRIMARY KEY,                   -- aiv_…
  authority_id uuid NOT NULL,
  token_hash   text NOT NULL UNIQUE,
  email_hash   text NOT NULL,
  email_domain text NOT NULL,
  role         text NOT NULL,
  is_admin     boolean NOT NULL DEFAULT false,
  all_reach    boolean NOT NULL DEFAULT false,
  office_ids   text[] NOT NULL DEFAULT '{}',
  area_ids     text[] NOT NULL DEFAULT '{}',
  sports       text[] NULL,
  invited_by   text NOT NULL,
  expires_at   timestamptz NOT NULL,
  used_at      timestamptz NULL,
  used_by      text NULL,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX authority_invitations_authority ON authority_invitations (authority_id, created_at);
