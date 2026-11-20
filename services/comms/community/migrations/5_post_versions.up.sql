-- PR 874 review, finding 4: an edit never destroys what was there. Each edit of a post's text or
-- tagged athletes keeps the previous version (safeguarding evidence, read by the DSL in
-- oversight). Versions live exactly as long as their post: they go when the retention purge or an
-- erasure deletes the post row (ON DELETE CASCADE), never before.
CREATE TABLE post_versions (
  id                  uuid PRIMARY KEY,
  tenant_id           uuid NOT NULL,
  post_id             uuid NOT NULL REFERENCES posts (id) ON DELETE CASCADE,
  body                text NOT NULL,                 -- PII / safeguarding evidence; never in the audit chain
  tagged_athlete_ids  text[] NOT NULL DEFAULT '{}',
  state               text NOT NULL,                 -- the post's state when this version was replaced
  replaced_at         timestamptz NOT NULL,
  replaced_by         uuid NOT NULL
);
CREATE INDEX IF NOT EXISTS post_versions_post_idx ON post_versions (tenant_id, post_id, replaced_at);
ALTER TABLE post_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE post_versions FORCE ROW LEVEL SECURITY;
CREATE POLICY post_versions_tenant_isolation ON post_versions
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY post_versions_migration_bypass ON post_versions
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
