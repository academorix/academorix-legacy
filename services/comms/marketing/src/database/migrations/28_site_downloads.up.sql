-- Website downloads, copied link pictures and the branded app (sites revamp wave 3f, 15 Nov 2026). Number 28: 26 is
-- site_asks (written in the same wave); re-check at merge.
--
-- site_downloads: one row per PDF an editor chose for a download section (`site-downloads.ts`).
--   key            the opaque per-site key the document and the public use (`dl_…`)
--   file_id        the platform/files file (`file_…`, purpose `site_download`, owner `site`)
--   name           the file name the visitor saves (`winter-camp-timetable.pdf`)
--   bytes          the file's size, copied from files once it is scanned clean
--   unused_since   when the published and draft documents stopped using it (purged 30 days later)
--   purged_at      when its file was deleted; the key then answers not_found everywhere
--
-- site_images.source: the video or post link a picture was copied from (`site-links.ts`), so the
-- same link pasted again reuses the copy. Null for an uploaded picture.
--
-- Personal data: none (a PDF the academy publishes, its name and size; the uploader's id).
-- Tenant-owned: RLS ENABLE + FORCE with the tenant policy (template: tenantTableSql).

CREATE TABLE site_downloads (
  tenant_id    uuid NOT NULL,
  key          text NOT NULL,
  file_id      text NOT NULL,
  name         text NOT NULL CHECK (char_length(name) BETWEEN 5 AND 120),
  bytes        integer NULL CHECK (bytes IS NULL OR bytes > 0),
  created_by   uuid NOT NULL,
  created_at   timestamptz NOT NULL,
  unused_since timestamptz NULL,
  purged_at    timestamptz NULL,
  PRIMARY KEY (tenant_id, key),
  UNIQUE (tenant_id, file_id)
);

ALTER TABLE site_downloads ENABLE ROW LEVEL SECURITY;
ALTER TABLE site_downloads FORCE ROW LEVEL SECURITY;
CREATE POLICY site_downloads_tenant_isolation ON site_downloads
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY site_downloads_migration_bypass ON site_downloads
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

ALTER TABLE site_images ADD COLUMN source text NULL CHECK (source IS NULL OR char_length(source) <= 500);
CREATE INDEX site_images_source_idx ON site_images (tenant_id, source) WHERE source IS NOT NULL;

-- site_branded_apps: the store listing of the academy's own app (the branded app add-on, canvas
-- EditorApp), as the team that sets the add-on up records it: in the stores' review or live, its
-- store name and ids (`site-app.ts`). Whether the add-on runs, and since when, is tenancy's
-- (`tenant_add_ons`); without a running add-on or a live listing the website promotes the
-- Academorix app with the academy chosen. No personal data.
CREATE TABLE site_branded_apps (
  tenant_id     uuid PRIMARY KEY,
  status        text NOT NULL CHECK (status IN ('in_review', 'live')),
  name          text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 30),
  app_store_id  text NULL CHECK (app_store_id IS NULL OR app_store_id ~ '^[0-9]{6,12}$'),
  play_package  text NULL CHECK (play_package IS NULL OR play_package ~ '^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$'),
  updated_at    timestamptz NOT NULL,
  CHECK (status <> 'live' OR (app_store_id IS NOT NULL AND play_package IS NOT NULL))
);

ALTER TABLE site_branded_apps ENABLE ROW LEVEL SECURITY;
ALTER TABLE site_branded_apps FORCE ROW LEVEL SECURITY;
CREATE POLICY site_branded_apps_tenant_isolation ON site_branded_apps
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY site_branded_apps_migration_bypass ON site_branded_apps
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
