-- PR 874 review, finding 2: a clip reference is only usable by the member it was issued to, in
-- the academy it was issued in, once. `requestClipUpload` records each issued upload here;
-- `createPost` accepts only an unused one issued to the caller (another academy's video, a live
-- input or a replay is never on this list).
CREATE TABLE clip_uploads (
  asset_ref   text NOT NULL,                 -- the provider's video id
  tenant_id   uuid NOT NULL,
  user_id     uuid NOT NULL,                 -- who asked for the upload
  issued_at   timestamptz NOT NULL,
  used_at     timestamptz NULL,              -- set when a post takes it (single use)
  post_id     uuid NULL,
  PRIMARY KEY (asset_ref)
);
CREATE INDEX IF NOT EXISTS clip_uploads_tenant_idx ON clip_uploads (tenant_id);
ALTER TABLE clip_uploads ENABLE ROW LEVEL SECURITY;
ALTER TABLE clip_uploads FORCE ROW LEVEL SECURITY;
CREATE POLICY clip_uploads_tenant_isolation ON clip_uploads
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY clip_uploads_migration_bypass ON clip_uploads
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
