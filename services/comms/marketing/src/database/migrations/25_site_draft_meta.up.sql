-- The Website draft's own facts for the editor (sites revamp, 15 Nov 2026). Number 25: the next one
-- after the revamp's 23 (18, 19 and 21 were left free by the parallel builders and stay unused, as
-- 11 already is; renumbering applied migrations would break databases that ran them).
--
--   draft_template  the template the draft was started from (Website editor Start: "one",
--                   "branches", "sports", "full"), so the Design tab's template card can name it;
--                   null for a draft not made from a template.
--   draft_editors   the members (user uuids, as text) who saved the draft since it last went live, first
--                   saver first, at most 20 (EditorHistory "unpublished changes by you and Dalia
--                   Ghanem"); emptied by every publish. Names are read per request, never stored.
--
-- Personal data: user ids only. Same table, same RLS (ENABLE + FORCE with the tenant policy).
ALTER TABLE site_documents
  ADD COLUMN draft_template text NULL,
  ADD COLUMN draft_editors text[] NOT NULL DEFAULT '{}';
