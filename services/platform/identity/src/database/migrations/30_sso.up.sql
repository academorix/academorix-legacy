-- Sign-in by realm, step d (docs/plans/signin-by-realm-2026-11-16.md): single sign-on per realm.
--
-- An organization or an authority connects its own identity provider (SAML 2.0 or OpenID
-- Connect), proves its email domains, maps its directory groups to roles, and may turn on SCIM.
-- Global by design like the rest of identity's credential tables (a realm is not one tenant);
-- enforced in code (sso.ts): every management read and write is filtered on the realm the caller
-- administers.
--
-- Secrets: an OIDC client secret is stored sealed under the `SsoSecretKeyring` application secret
-- (`client_secret_sealed`, never returned or logged); a SCIM token as SHA-256 only. A SAML
-- certificate is public material: stored as PEM with its SHA-256 fingerprint and expiry, shown by
-- fingerprint ending only.

CREATE TABLE sso_connections (
  id                    uuid PRIMARY KEY,           -- sso_…
  realm_kind            text NOT NULL CHECK (realm_kind IN ('organization', 'authority')),
  realm_id              text NOT NULL,              -- acc_… / aut_…
  protocol              text NOT NULL CHECK (protocol IN ('saml', 'oidc')),
  label                 text NOT NULL,              -- the button: "Microsoft Entra ID"
  status                text NOT NULL DEFAULT 'draft'
                        CHECK (status IN ('draft', 'configured', 'failing', 'disabled')),
  -- SAML
  idp_entity_id         text NULL,
  idp_sso_url           text NULL,
  idp_cert_pem          text NULL,
  idp_cert_fingerprint  text NULL,                  -- SHA-256, hex
  idp_cert_not_after    timestamptz NULL,
  -- OIDC
  issuer                text NULL,
  client_id             text NULL,
  client_secret_sealed  text NULL,
  client_secret_key_id  text NULL,
  -- both
  attribute_map         jsonb NOT NULL DEFAULT '{}'::jsonb,
  jit                   boolean NOT NULL DEFAULT true,
  scim_enabled          boolean NOT NULL DEFAULT false,
  scim_token_hash       text NULL UNIQUE,
  last_test_at          timestamptz NULL,
  last_test_passed      boolean NULL,
  last_test_steps       jsonb NULL,                  -- shapes and counts only, never a value
  revision              int NOT NULL DEFAULT 1,
  created_by            text NOT NULL,
  updated_by            text NOT NULL,
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now(),
  UNIQUE (realm_kind, realm_id)                      -- one connection per realm
);

-- Email domains a realm proves (TXT `_academorix-sso.<domain>` = `academorix-sso=<token>`). A
-- verified domain belongs to one connection; home-realm discovery reads verified rows only.
CREATE TABLE sso_domains (
  id                  uuid PRIMARY KEY,
  connection_id       uuid NOT NULL REFERENCES sso_connections (id) ON DELETE CASCADE,
  domain              text NOT NULL CHECK (domain = lower(domain)),
  verification_token  text NOT NULL,
  status              text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'verified')),
  verified_at         timestamptz NULL,
  created_at          timestamptz NOT NULL DEFAULT now(),
  UNIQUE (connection_id, domain)
);
CREATE UNIQUE INDEX sso_domains_verified ON sso_domains (domain) WHERE status = 'verified';

-- Directory group → role (and reach) in the realm.
CREATE TABLE sso_group_roles (
  connection_id  uuid NOT NULL REFERENCES sso_connections (id) ON DELETE CASCADE,
  group_name     text NOT NULL,
  role           text NOT NULL,
  reach          jsonb NOT NULL DEFAULT '{}'::jsonb,
  position       int NOT NULL DEFAULT 0,             -- the first matching row wins (authority)
  PRIMARY KEY (connection_id, group_name)
);

-- Which account a provider's subject is (SHA-256 of NameID / `sub`; never the raw value).
CREATE TABLE sso_identities (
  connection_id  uuid NOT NULL REFERENCES sso_connections (id) ON DELETE CASCADE,
  subject_hash   text NOT NULL,
  user_id        text NOT NULL,
  last_seen_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (connection_id, subject_hash)
);
CREATE INDEX sso_identities_user ON sso_identities (user_id);

-- One sign-in attempt: state (SHA-256), OIDC verifier and nonce (sealed / hashed), where to return.
-- Ten minutes, single use. `purpose` = sign_in | test.
CREATE TABLE sso_states (
  state_hash        text PRIMARY KEY,
  connection_id     uuid NOT NULL REFERENCES sso_connections (id) ON DELETE CASCADE,
  purpose           text NOT NULL CHECK (purpose IN ('sign_in', 'test')),
  return_host       text NULL,
  verifier_sealed   text NULL,
  verifier_key_id   text NULL,
  nonce_hash        text NULL,
  saml_request_id   text NULL,
  started_by        text NULL,                      -- the administrator running a test
  expires_at        timestamptz NOT NULL,
  used_at           timestamptz NULL
);
CREATE INDEX sso_states_expires ON sso_states (expires_at);

-- The one-time hand-off from a verified provider answer to the session cookie on the auth host
-- (the console hand-off pattern): SHA-256 of the code, 60 seconds, single use.
CREATE TABLE sso_handoffs (
  code_hash    text PRIMARY KEY,
  user_id      text NOT NULL,
  connection_id uuid NOT NULL REFERENCES sso_connections (id) ON DELETE CASCADE,
  mfa          boolean NOT NULL DEFAULT false,      -- the provider said it proved a second factor
  return_host  text NULL,
  expires_at   timestamptz NOT NULL,
  used_at      timestamptz NULL
);

-- SCIM provisioning counts (no person data): one row per sync event kind per day.
CREATE TABLE scim_events (
  connection_id uuid NOT NULL REFERENCES sso_connections (id) ON DELETE CASCADE,
  day           date NOT NULL,
  joiners       int NOT NULL DEFAULT 0,
  leavers       int NOT NULL DEFAULT 0,
  changed       int NOT NULL DEFAULT 0,
  errors        int NOT NULL DEFAULT 0,
  PRIMARY KEY (connection_id, day)
);

-- SAML request ids awaiting their response (node-saml's InResponseTo cache, shared by every
-- instance): an unsolicited or replayed response is refused. Swept after an hour.
CREATE TABLE sso_saml_requests (
  request_id  text PRIMARY KEY,
  created_at  timestamptz NOT NULL DEFAULT now()
);

-- SCIM group membership as the directory pushes it (group names are the directory's own): the
-- realm role is recomputed from these through sso_group_roles whenever they change.
CREATE TABLE scim_group_members (
  connection_id uuid NOT NULL REFERENCES sso_connections (id) ON DELETE CASCADE,
  group_name    text NOT NULL,
  user_id       text NOT NULL,
  PRIMARY KEY (connection_id, group_name, user_id)
);
CREATE INDEX scim_group_members_user ON scim_group_members (connection_id, user_id);

-- Who last set an official's status: an administrator's suspension is never undone by single
-- sign-on or SCIM, which may only lift what they themselves set (sso.ts applyRole).
ALTER TABLE authority_members ADD COLUMN status_by text NULL
  CHECK (status_by IS NULL OR status_by IN ('admin', 'sso', 'scim'));

-- Verified domains are re-checked daily; three failed checks in a row and the domain is pending.
ALTER TABLE sso_domains ADD COLUMN failed_checks int NOT NULL DEFAULT 0;
ALTER TABLE sso_domains ADD COLUMN last_checked_at timestamptz NULL;
