-- Academy website (ADR-0021, row 15.22): one site document per academy — menus, pages made of
-- allow-listed sections, SEO (`SiteDocument` in @academorix/domain; no HTML, no scripts).
-- `draft` is what the editor saves; `published` is what the public site serves (null = not live).
-- Tenant-owned: RLS ENABLE + FORCE. PII: none by design (an academy's public contact details).
CREATE TABLE site_documents (
  tenant_id    uuid PRIMARY KEY,
  draft        jsonb NOT NULL,
  published    jsonb NULL,
  version      int NOT NULL,
  updated_by   uuid NOT NULL,
  updated_at   timestamptz NOT NULL,
  published_by uuid NULL,
  published_at timestamptz NULL
);

ALTER TABLE site_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE site_documents FORCE ROW LEVEL SECURITY;
CREATE POLICY site_documents_tenant_isolation ON site_documents
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY site_documents_migration_bypass ON site_documents
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
