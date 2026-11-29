-- Website published versions (sites revamp, canvas EditorHistory, 15 Nov 2026). Number 17: the next
-- free one here and on every local ref at 2026-11-15 (15 is site_images); re-check at merge.
--
-- site_versions: one row per publish of the redesigned website (`site-versions.ts`), written in the
-- same transaction as the publish, so the list is exactly what went live and when. The last 50 per
-- academy are kept (older ones are deleted at the next publish). "Restore as draft" copies a row's
-- document into the draft through the same version guard as a save; nothing here is ever served to
-- the public.
--
--   id             `ver_…` public id material (random, 12 base64url characters)
--   seq            1, 2, 3 … per academy (the version number staff see)
--   document       the published SiteDocumentV2 exactly as it went live
--   previous       the document that was live before (null for the first publish): the change list
--   draft_version  site_documents.version that was published
--   published_by   the member who published (a user id; the name is read per request, never stored)
--
-- Personal data: a user id only (no name). Content: the academy's own public words and chosen record
-- refs, as site_documents holds them. Tenant-owned: RLS ENABLE + FORCE with the tenant policy
-- (template: tenantTableSql); tenant erasure deletes it with the academy.

CREATE TABLE site_versions (
  tenant_id     uuid NOT NULL,
  id            text NOT NULL,
  seq           integer NOT NULL CHECK (seq > 0),
  document      jsonb NOT NULL,
  previous      jsonb NULL,
  draft_version integer NOT NULL,
  published_by  uuid NOT NULL,
  published_at  timestamptz NOT NULL,
  PRIMARY KEY (tenant_id, id),
  UNIQUE (tenant_id, seq)
);
CREATE INDEX site_versions_recent_idx ON site_versions (tenant_id, seq DESC);

ALTER TABLE site_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE site_versions FORCE ROW LEVEL SECURITY;
CREATE POLICY site_versions_tenant_isolation ON site_versions
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY site_versions_migration_bypass ON site_versions
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
