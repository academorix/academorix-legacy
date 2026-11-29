-- "Sample result" marks (vision engine G-15; docs/standards/ui.md "Sample results"): video-analysis
-- marks every read of the demo engine's output `sample`, and the assistant keeps that mark where
-- an answer outlives its question.
--   ai_drafts.sample          the draft was written from the demo engine's numbers (today the
--                             video.match-summary capability and chat answers whose tools returned a
--                             sample); returned on the draft's read so the apps show the notice.
--   assistant_threads.sample  an answer in this saved conversation used sample facts: every later
--                             answer keeps the "Sample result" block and the model is reminded.
--                             Set once by the chat socket, never cleared.
-- Both are a yes / no about how a result was made: no personal data. Existing rows are false (no
-- earlier answer carried the mark server-side). Both tables keep their RLS (ENABLE + FORCE).
ALTER TABLE ai_drafts ADD COLUMN sample boolean NOT NULL DEFAULT false;
ALTER TABLE assistant_threads ADD COLUMN sample boolean NOT NULL DEFAULT false;
