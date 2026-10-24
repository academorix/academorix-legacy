-- scheduling: coach availability exceptions (spec 057 V.27 / C5). A coach (or staff who book)
-- marks whole local days away — leave, a tournament, other — stored as a busy block with
-- provider 'exception' so the planner's conflicts and private-session booking route around it.
-- The reason is a fixed word, never free text. No new table; RLS on busy_blocks is unchanged.

ALTER TABLE busy_blocks
  ADD COLUMN reason text NULL;                       -- leave | tournament | other (exceptions only)

COMMENT ON COLUMN busy_blocks.provider IS 'google | microsoft | leave | exception';
