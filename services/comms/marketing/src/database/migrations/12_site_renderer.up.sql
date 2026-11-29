-- Academy website v2 (plan sites-builder-2026-11-12, Stage 1). Number 12: 11 is taken on remote
-- branches (11_ab_tests_imports); re-check against origin/* at merge.
--
--   published_renderer  which renderer the live copy uses, recorded at publish from the
--                       `sites.renderer` flag (the public site has no signed-in caller to read flags
--                       with): NULL = classic (every site published before this), 'v2' = redesigned.
--   classic_published   the last v1 (classic) published document, kept at the first v2 publish:
--                       the academy's way back (revert) and what a Worker that can't render v2 is
--                       served.
--   classic_draft       the last v1 draft, kept at the first v2 save: what the old editor shows
--                       (read-only) once the draft is v2.
--   data_salt           random per academy: the key of each chosen record in the public live data
--                       is an HMAC of its id under this salt, so the public key works nowhere else.
--
-- No personal data (public site content and a random salt). RLS is unchanged: site_documents is
-- ENABLE + FORCE with the tenant policy (migration 7).
ALTER TABLE site_documents
  ADD COLUMN published_renderer text NULL
    CHECK (published_renderer IS NULL OR published_renderer = 'v2'),
  ADD COLUMN classic_published jsonb NULL,
  ADD COLUMN classic_draft jsonb NULL,
  ADD COLUMN data_salt text NULL;
