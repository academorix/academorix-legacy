-- Website co-editing (plan sites-builder-2026-11-12 §18, Stage 3b, behind `sites.coedit`): the
-- shared live draft of the academy website as one merged Yjs state per academy. Number 13: the next
-- free one here and on every origin/* ref at 2026-11-12 (12 is site_renderer); re-check at merge.
--
--   ydoc_state     Y.encodeStateAsUpdate of the merged document (≤ 512 KiB, checked in code). Only
--                  ever merged, never replaced, except a compaction (rebuilt from the draft) when no
--                  live session holds it. There is no update log.
--   size_bytes     length of ydoc_state.
--   draft_version  the site_documents.version already folded into this state: a draft saved
--                  outside the live session (the 3a editor, a revert) has a higher version and is
--                  folded in as one more change on the next load or snapshot.
--   draft_base     that draft as JSON: the fold applies only what the outside save changed
--                  (draft_base → the new draft), so live edits not yet snapshotted are kept.
--
-- Content: the academy's public site words and chosen record refs, exactly what the draft holds; no
-- personal data. Tenant-owned: RLS ENABLE + FORCE (template: tenantTableSql). Additive: nothing
-- reads it while `sites.coedit` is off.

CREATE TABLE site_live_documents (
  tenant_id     uuid PRIMARY KEY,
  ydoc_state    bytea NOT NULL,
  size_bytes    int NOT NULL,
  draft_version int NOT NULL,
  draft_base    jsonb NOT NULL,
  updated_by    uuid NOT NULL,
  updated_at    timestamptz NOT NULL
);

ALTER TABLE site_live_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE site_live_documents FORCE ROW LEVEL SECURITY;
CREATE POLICY site_live_documents_tenant_isolation ON site_live_documents
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY site_live_documents_migration_bypass ON site_live_documents
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
