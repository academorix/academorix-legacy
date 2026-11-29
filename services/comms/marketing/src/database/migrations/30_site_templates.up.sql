-- The starter template catalogue (sites revamp wave 3g, 15 Nov 2026; board OpsStarterTemplates).
--
-- Platform content, GLOBAL by design (no tenant column, no RLS), edited by Academorix operators
-- (`website_content`): the templates an academy picks from when it starts its website.
--
--   site_templates          one row per template: Live (has a published version), Draft (none yet) or
--                           Retired (new academies cannot pick it; sites already made from it keep working)
--   site_template_versions  its versions; a published version is frozen, at most one open draft per
--                           template. `words` are the structural words (page names, button words) per
--                           language; `layout` is the page structure the server builds with them.
--   site_template_uses      tenant table: the template and version an academy started its site from
--                           (the "Used by N academies" count; never changes by itself)
--
-- Personal data: operator display names as they were at the time.

CREATE TABLE site_templates (
  key            text PRIMARY KEY CHECK (key ~ '^[a-z][a-z0-9-]{1,30}$'),
  status         text NOT NULL CHECK (status IN ('live','draft','retired')),
  copied_from    text NULL,
  retired_reason text NULL CHECK (retired_reason IS NULL OR char_length(retired_reason) BETWEEN 10 AND 500),
  retired_name   text NULL,
  retired_at     timestamptz NULL,
  created_at     timestamptz NOT NULL
);

CREATE TABLE site_template_versions (
  key            text NOT NULL REFERENCES site_templates (key) ON DELETE CASCADE,
  version        integer NOT NULL CHECK (version >= 1),
  state          text NOT NULL CHECK (state IN ('draft','published')),
  name           jsonb NOT NULL,
  description    jsonb NOT NULL DEFAULT '{}'::jsonb,
  suits          text[] NOT NULL DEFAULT '{}',
  layout         text NOT NULL CHECK (layout IN ('one','branches','sports','full')),
  needs          jsonb NULL,
  words          jsonb NOT NULL DEFAULT '{}'::jsonb,
  note           text NULL CHECK (note IS NULL OR char_length(note) <= 500),
  author_name    text NOT NULL,
  created_at     timestamptz NOT NULL,
  updated_at     timestamptz NOT NULL,
  published_name text NULL,
  published_at   timestamptz NULL,
  PRIMARY KEY (key, version)
);
CREATE UNIQUE INDEX site_template_versions_one_draft ON site_template_versions (key)
  WHERE state = 'draft';

CREATE TABLE site_template_uses (
  tenant_id uuid PRIMARY KEY,
  key       text NOT NULL,
  version   integer NOT NULL,
  used_at   timestamptz NOT NULL
);

ALTER TABLE site_template_uses ENABLE ROW LEVEL SECURITY;
ALTER TABLE site_template_uses FORCE ROW LEVEL SECURITY;
CREATE POLICY site_template_uses_tenant_isolation ON site_template_uses
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY site_template_uses_migration_bypass ON site_template_uses
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
