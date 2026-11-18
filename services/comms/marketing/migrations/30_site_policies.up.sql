-- Website policies and the trial / VAT words (sites revamp wave 3g, 15 Nov 2026; board SitePolicies).
--
--   site_policy_templates  GLOBAL by design (no tenant column, no RLS): the platform's template of each
--                          policy (privacy, refunds, terms), one row per version, published by an operator
--   site_policy_versions   an academy's policy history: a draft, the published version (visitors read it),
--                          and the superseded ones (every publish is kept; restore makes a new draft).
--                          `template_version` is the platform template it started from;
--                          `base_template_version` the one its text is compared to in a review.
--   site_trial_terms       the academy's words on money: "A trial is free" / "A trial costs AED 50.00" and
--                          the VAT note. The rate and the VAT status are Finance's, read at serve time.
--
-- Personal data: staff user ids only (who wrote / published); names are read per request.

CREATE TABLE site_policy_templates (
  kind           text NOT NULL CHECK (kind IN ('privacy','refunds','terms')),
  version        integer NOT NULL CHECK (version >= 1),
  -- a bound like every text column has (follow-up 13): one policy in fifteen languages is far under 1 MB
  content        jsonb NOT NULL CHECK (octet_length(content::text) <= 1000000),
  note           text NULL CHECK (note IS NULL OR char_length(note) <= 500),
  published_name text NOT NULL,
  published_at   timestamptz NOT NULL,
  PRIMARY KEY (kind, version)
);

CREATE TABLE site_policy_versions (
  tenant_id             uuid NOT NULL,
  kind                  text NOT NULL CHECK (kind IN ('privacy','refunds','terms')),
  version               integer NOT NULL CHECK (version >= 1),
  status                text NOT NULL CHECK (status IN ('draft','published','superseded')),
  content               jsonb NOT NULL CHECK (octet_length(content::text) <= 1000000),
  template_version      integer NULL,
  base_template_version integer NULL,
  restored_from         integer NULL,
  author_id             uuid NOT NULL,
  published_by          uuid NULL,
  published_at          timestamptz NULL,
  created_at            timestamptz NOT NULL,
  updated_at            timestamptz NOT NULL,
  PRIMARY KEY (tenant_id, kind, version),
  CHECK (status <> 'published' OR published_at IS NOT NULL)
);
CREATE UNIQUE INDEX site_policy_versions_one_draft ON site_policy_versions (tenant_id, kind)
  WHERE status = 'draft';
CREATE UNIQUE INDEX site_policy_versions_one_live ON site_policy_versions (tenant_id, kind)
  WHERE status = 'published';

CREATE TABLE site_trial_terms (
  tenant_id         uuid PRIMARY KEY,
  trial_kind        text NULL CHECK (trial_kind IN ('free','priced')),
  trial_price_minor bigint NULL CHECK (trial_price_minor IS NULL OR trial_price_minor > 0),
  trial_currency    text NULL CHECK (trial_currency IS NULL OR trial_currency ~ '^[A-Z]{3}$'),
  vat_note          text NULL CHECK (vat_note IN ('included','none')),
  updated_by        uuid NOT NULL,
  updated_at        timestamptz NOT NULL,
  -- COALESCE: a NULL kind with a price used to pass (NULL = false is NULL, which a CHECK accepts)
  CHECK (COALESCE(trial_kind = 'priced', false) = (trial_price_minor IS NOT NULL AND trial_currency IS NOT NULL))
);

ALTER TABLE site_policy_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE site_policy_versions FORCE ROW LEVEL SECURITY;
CREATE POLICY site_policy_versions_tenant_isolation ON site_policy_versions
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY site_policy_versions_migration_bypass ON site_policy_versions
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

ALTER TABLE site_trial_terms ENABLE ROW LEVEL SECURITY;
ALTER TABLE site_trial_terms FORCE ROW LEVEL SECURITY;
CREATE POLICY site_trial_terms_tenant_isolation ON site_trial_terms
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY site_trial_terms_migration_bypass ON site_trial_terms
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
