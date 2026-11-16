-- Sign-in by realm (docs/plans/signin-by-realm-2026-11-16.md, step a).
--
-- The host a person came from decides the realm they sign in to: platform, academy, organization,
-- authority or ops. Academy hosts are already known (tenants.slug, custom_domains). This adds:
--
-- 1. accounts.slug: an organization's own address `<slug>.<apex>`. Academies and organizations share
--    one slug namespace (one label under the apex); tenancy checks both tables (code) and each
--    table keeps its own unique index.
--
-- 2. authorities: the Oversight authorities as the sign-in page may show them. Global registry like
--    accounts / tenants (an authority is not a tenant and holds no academy data); public facts only
--    (name, brand, languages). Created and changed by Ops; Oversight's own data lives in its service.
--
-- 3. realm_hosts: routing data (host → organization or authority), global by design like
--    custom_domain_index: the signed-out sign-in page reads it before anyone is known. A host is
--    proven with a TXT record (`_academorix.<host>` = `academorix-verify=<token>`), as academy custom
--    domains are; only a verified row routes. Academy custom domains stay in custom_domains (RLS).
--
-- 4. realm_sign_in_profiles: an organization's or an authority's sign-in policy and sign-in copy
--    (an academy's live in the settings service under its tenant). Global, code-enforced: written
--    only by that realm's owners / admins and by Ops, read by the sign-in context and identity.
--
-- No tenant_id anywhere here, so no RLS: every read is filtered in code on a realm the caller
-- administers, or answers presentation-safe fields for a host (isolation tests in realms.test.ts).

ALTER TABLE accounts ADD COLUMN slug text NULL
  CHECK (slug IS NULL OR slug = lower(slug));
ALTER TABLE accounts ADD COLUMN updated_at timestamptz NULL;
-- A changed or cleared organization address is held for 90 days (as an academy's, ADR 0014 §2):
-- nobody else can take it while old links still point there, and it still leads to the
-- organization's sign-in.
ALTER TABLE accounts ADD COLUMN previous_slug text NULL;
ALTER TABLE accounts ADD COLUMN previous_slug_until timestamptz NULL;
CREATE INDEX accounts_previous_slug ON accounts (previous_slug) WHERE previous_slug IS NOT NULL;
CREATE UNIQUE INDEX accounts_slug_unique ON accounts (slug) WHERE slug IS NOT NULL;

-- An organization member made by single sign-on or SCIM (`sso`) can be changed or removed by
-- them; a member an owner added (NULL) never is (sso-members.ts).
ALTER TABLE account_members ADD COLUMN source text NULL CHECK (source IS NULL OR source = 'sso');

CREATE TABLE authorities (
  id          uuid PRIMARY KEY,                  -- UUIDv7; public id aut_…
  slug        text NOT NULL UNIQUE CHECK (slug = lower(slug)),
  short_name  text NOT NULL,                     -- "NYSA"
  name        jsonb NOT NULL,                    -- localized: { "en": "…", "ar": "…" }
  status      text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended', 'closed')),
  environment text NOT NULL DEFAULT 'production' CHECK (environment IN ('beta', 'staging', 'production')),
  brand       jsonb NOT NULL DEFAULT '{}'::jsonb, -- accent, logoUrl, logoDarkUrl (public facts)
  languages   text[] NOT NULL DEFAULT ARRAY['en']::text[],
  created_by  text NOT NULL,                     -- the operator (usr_…)
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

-- Like custom_domains, several realms may hold a *pending* row for one host (adding proves
-- nothing, so it must not let a squatter block the real owner); only one row per host can be
-- *verified* (the TXT token decides), and tenancy also refuses a host verified as an academy's
-- custom domain (code: the two tables are checked together under one advisory lock).
CREATE TABLE realm_hosts (
  id                 uuid PRIMARY KEY,
  host               text NOT NULL CHECK (host = lower(host)),
  realm_kind         text NOT NULL CHECK (realm_kind IN ('organization', 'authority')),
  realm_id           uuid NOT NULL,              -- accounts.id or authorities.id
  surface            text NOT NULL DEFAULT 'console'
                     CHECK (surface IN ('console', 'officials', 'register', 'portal')),
  verification_token text NOT NULL,
  status             text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'verified')),
  last_problem       text NULL,                  -- txt_missing | txt_mismatch | not_routed | taken
  last_checked_at    timestamptz NULL,
  -- Consecutive failed re-checks of a verified host: one DNS blip never demotes it (realms.ts).
  failed_checks      int NOT NULL DEFAULT 0,
  verified_at        timestamptz NULL,
  cf_hostname_id     text NULL,                  -- Cloudflare for SaaS custom hostname (ADR 0014 §7)
  cf_error           text NULL,
  live_at            timestamptz NULL,
  created_by         text NOT NULL,
  created_at         timestamptz NOT NULL DEFAULT now(),
  UNIQUE (host, realm_kind, realm_id)
);
CREATE UNIQUE INDEX realm_hosts_verified_host ON realm_hosts (host) WHERE status = 'verified';
CREATE INDEX realm_hosts_realm ON realm_hosts (realm_kind, realm_id);

CREATE TABLE realm_sign_in_profiles (
  realm_kind text NOT NULL CHECK (realm_kind IN ('organization', 'authority')),
  realm_id   uuid NOT NULL,
  policy     jsonb NOT NULL,                     -- @academorix/domain SignInPolicy, validated in code
  branding   jsonb NOT NULL DEFAULT '{}'::jsonb, -- heading, welcome, privacyUrl, termsUrl, languages
  revision   int NOT NULL DEFAULT 1,
  updated_by text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (realm_kind, realm_id)
);
