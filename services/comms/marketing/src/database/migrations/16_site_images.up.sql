-- Academy website pictures (sites revamp, content contract §2, 14 Nov 2026). Number 16: the next free
-- one here and on every origin/* ref at 2026-11-14 (14 is crm_leads); re-check at merge.
--
-- site_images: one row per picture an editor uploaded for the website (`site-images.ts`).
--   key            the opaque per-site key the document and the public use (`img_…`)
--   file_id        the platform/files file (`file_…`, purpose `site_image`, owner `site`)
--   people         who is in it, as the editor declared at upload (audited): none | staff | athletes
--   athletes       the athletes tagged (`ath_…`), when people = athletes; never public
--   width, height  the largest derived width's size, copied from files once it exists
--   unused_since   when the published and draft documents stopped using it (purged 30 days later)
--   purged_at      when its file was deleted: unused for 30 days, or a tagged athlete's photo consent
--                  was withdrawn (purge_reason); the key then answers not_found everywhere
--
-- site_image_consents: per tagged athlete, whether the photo rule holds now (people's photo answer
-- AND an explicit Consent Centre Photo yes), as last read from people and safety. A withdrawal sets
-- it to false at once (the consent-changed and athlete-updated events); an hourly re-read catches a
-- lost event. No row = not known yet: read on first use, never assumed.
--
-- Personal data: athlete ids only (no name, no picture bytes, no alt text here). Tenant-owned: RLS
-- ENABLE + FORCE with the tenant policy (template: tenantTableSql).

CREATE TABLE site_images (
  tenant_id    uuid NOT NULL,
  key          text NOT NULL,
  file_id      text NOT NULL,
  people       text NOT NULL CHECK (people IN ('none', 'staff', 'athletes')),
  athletes     text[] NOT NULL DEFAULT '{}',
  width        integer NULL CHECK (width IS NULL OR width > 0),
  height       integer NULL CHECK (height IS NULL OR height > 0),
  created_by   uuid NOT NULL,
  created_at   timestamptz NOT NULL,
  updated_by   uuid NULL,
  updated_at   timestamptz NULL,
  unused_since timestamptz NULL,
  purged_at    timestamptz NULL,
  purge_reason text NULL CHECK (purge_reason IS NULL OR purge_reason IN ('unused', 'withdrawn')),
  PRIMARY KEY (tenant_id, key),
  UNIQUE (tenant_id, file_id),
  CHECK ((people = 'athletes') = (cardinality(athletes) > 0))
);
-- Leads with tenant_id (finding SITE-B17): every read of this table is one academy's, so the index is
-- searched by tenant first and by the tagged athletes second (btree_gin lets a GIN index hold a uuid).
CREATE EXTENSION IF NOT EXISTS btree_gin;
CREATE INDEX site_images_athletes_idx ON site_images USING gin (tenant_id, athletes);

ALTER TABLE site_images ENABLE ROW LEVEL SECURITY;
ALTER TABLE site_images FORCE ROW LEVEL SECURITY;
CREATE POLICY site_images_tenant_isolation ON site_images
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY site_images_migration_bypass ON site_images
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

CREATE TABLE site_image_consents (
  tenant_id  uuid NOT NULL,
  athlete_id text NOT NULL,
  allowed    boolean NOT NULL,
  checked_at timestamptz NOT NULL,
  PRIMARY KEY (tenant_id, athlete_id)
);

ALTER TABLE site_image_consents ENABLE ROW LEVEL SECURITY;
ALTER TABLE site_image_consents FORCE ROW LEVEL SECURITY;
CREATE POLICY site_image_consents_tenant_isolation ON site_image_consents
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY site_image_consents_migration_bypass ON site_image_consents
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
