-- Wave 3j (sites revamp, 15 Nov 2026), number 33.
--
-- site_downloads.removed_at / removed_by
--     when a download section stopped naming the file in the draft, and who saved that (canvas
--     EditorEmbedBlocks "Removed 15 Nov 2026, 11:20 by Mariam Saleh"). Cleared when a draft names
--     the file again. The file itself is still deleted 30 days after nothing uses it
--     (`purged_at`, unchanged). A user id; the name is read from identity when shown.
--
-- site_post_checks: whether the post a social section links to still exists on its service
--     (canvas EditorEmbedBlocks "When the post is gone"). One row per post link of an academy,
--     written by the daily check (`site-post-checks.ts`): `gone` only after the service answered
--     "not found" or "gone", never on a timeout or an error. No personal data (a public post link).
--     Tenant-owned: RLS ENABLE + FORCE with the tenant policy.
ALTER TABLE site_downloads
  ADD COLUMN removed_at timestamptz NULL,
  ADD COLUMN removed_by uuid NULL;

CREATE TABLE site_post_checks (
  tenant_id   uuid NOT NULL,
  url         text NOT NULL CHECK (char_length(url) BETWEEN 10 AND 500),
  state       text NOT NULL CHECK (state IN ('ok', 'gone')),
  checked_at  timestamptz NOT NULL,
  gone_since  timestamptz NULL,
  PRIMARY KEY (tenant_id, url)
);

ALTER TABLE site_post_checks ENABLE ROW LEVEL SECURITY;
ALTER TABLE site_post_checks FORCE ROW LEVEL SECURITY;
CREATE POLICY site_post_checks_tenant_isolation ON site_post_checks
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY site_post_checks_migration_bypass ON site_post_checks
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
