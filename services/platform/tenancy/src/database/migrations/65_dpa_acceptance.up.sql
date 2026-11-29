-- drafts-findings-5, finding 2: the academy record keeps which data processing agreement it accepted,
-- when, and who accepted it for the academy (the founder at sign-up). Written by `provisionTenant` when
-- the self-serve sign-up founds an academy (`DPA_VERSION` in @academorix/domain, today "v1.0"); shown
-- read-only on the academy's Ops page.
--
--   dpa_version_accepted  the version, e.g. "v1.0"; null = nobody accepted one (an academy we provision)
--   dpa_accepted_at       when it was accepted; null for a pre-record academy
--   dpa_accepted_by       the user public id (usr_…) who accepted it; null for a pre-record academy
--
-- Backfill: every academy that exists before this release signed up under v1.0, but nothing recorded
-- when or who. It gets "v1.0 (pre-record)" (`DPA_VERSION_PRE_RECORD`) and no time or person: we do not
-- invent an acceptance we did not record.
--
-- DEPLOY WINDOW: an academy the previous release founds after this migration ran keeps null (the old
-- code does not write the columns). Ops shows that as "Not recorded".
--
-- Idempotent: the columns are added only when missing, and the backfill touches only empty rows.
--
-- Down (by hand):
--   ALTER TABLE tenants DROP COLUMN IF EXISTS dpa_accepted_by;
--   ALTER TABLE tenants DROP COLUMN IF EXISTS dpa_accepted_at;
--   ALTER TABLE tenants DROP COLUMN IF EXISTS dpa_version_accepted;
--
-- `tenants` is a global registry (its own id IS the tenant id; no RLS): unchanged.

ALTER TABLE tenants ADD COLUMN IF NOT EXISTS dpa_version_accepted text NULL;
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS dpa_accepted_at timestamptz NULL;
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS dpa_accepted_by text NULL;

UPDATE tenants SET dpa_version_accepted = 'v1.0 (pre-record)' WHERE dpa_version_accepted IS NULL;
