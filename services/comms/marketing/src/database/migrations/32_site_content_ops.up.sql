-- Ops side of the website content (sites revamp wave 3h, 15 Nov 2026; boards OpsWordCatalogue,
-- OpsStarterTemplates). Number 32: 30 is the highest at the time of writing; re-check at merge.
--
-- Both tables are GLOBAL platform content (no tenant column, no RLS), as before.
--
--   site_word_versions.approver_id / approver_name
--       the operator the author asked to approve ("Waiting for Omar Saleh"); NULL = any other
--       operator with `website_content` may. Names as they were at the time (history rows).
--   site_template_versions.colour
--       the colour of the template card's miniature; a fact of the version, frozen when published.

ALTER TABLE site_word_versions
  ADD COLUMN approver_id   text NULL,
  ADD COLUMN approver_name text NULL;

ALTER TABLE site_template_versions
  ADD COLUMN colour text NOT NULL DEFAULT 'green'
    CHECK (colour IN ('green','orange','blue','violet','rose','teal','amber','graphite'));

-- The four first templates keep distinct colours (a new template starts green).
UPDATE site_template_versions SET colour = 'blue'   WHERE key = 'branches' AND author_name = 'Academorix';
UPDATE site_template_versions SET colour = 'orange' WHERE key = 'sports'   AND author_name = 'Academorix';
UPDATE site_template_versions SET colour = 'violet' WHERE key = 'full'     AND author_name = 'Academorix';
