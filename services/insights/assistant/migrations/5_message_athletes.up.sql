-- Saved conversations and per-child AI consent (C9, safety review 2026-11-12).
--
-- assistant_messages.athlete_ids: the athletes whose records a turn read (their public ids, ath_…,
-- from the turn's record handles), set on every message of that turn. Before a saved
-- conversation's messages go back to the model as history, are shown again or listed, the
-- assistant reads the children's current AI consent from safety; messages of a child whose
-- consent is no longer a yes are deleted (threads.ts `forgetWithdrawn`). Ids only, the owner's
-- own rows; RLS unchanged (the table is already ENABLE + FORCE).

ALTER TABLE assistant_messages ADD COLUMN athlete_ids text[] NOT NULL DEFAULT '{}';
