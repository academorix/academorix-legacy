-- community: stickers on a story (ACA-699, FA-12b). A small list of coded stickers placed over the
-- story's one photo or clip: an emoji from a fixed list, a coded label the phone words in the
-- member's language, or a score (two numbers, never an opponent's name). No free text, no person,
-- no record id, so nothing here is personal data. Posts keep an empty list.
--
-- RLS: posts keeps ENABLE + FORCE and its tenant policy; one column.
ALTER TABLE posts ADD COLUMN stickers jsonb NOT NULL DEFAULT '[]';
