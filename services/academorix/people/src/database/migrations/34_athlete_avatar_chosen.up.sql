-- people, step 34 (ACA-3346): who chose an athlete's character, and when.
--
-- The console athlete record says "Character chosen by <guardian>, <date>" (board AthleteCharactersConsole,
-- console-direction canvas). Only the athlete's guardians and the athlete themself choose it
-- (`saveAthleteAvatar`), so the chooser is always one of them.
--
-- 1. avatar_chosen_by_user_id: usr_… of the guardian or the athlete who saved the current choice; the name is
--    read from people's own guardian record (or the athlete) when the record is shown, never copied here.
--    "Who did something": an account merge keeps it (account-merge-moves.ts, KEPT).
-- 2. avatar_chosen_at: when the current choice was saved.
--
-- Both are written together by `saveAthleteAvatar` and cleared together when the family goes back to the
-- default character (avatar = null). Choices saved before this step have neither: the record then says the
-- family chose it, without a name or date. Additive; no row changes; RLS of the table is untouched.
ALTER TABLE athletes
  ADD COLUMN avatar_chosen_by_user_id uuid NULL,
  ADD COLUMN avatar_chosen_at timestamptz NULL;

-- NOT VALID: no scan of existing rows under the lock. Both columns were added above and are NULL in every
-- existing row, so those rows already satisfy it; every insert and update from now on is checked.
ALTER TABLE athletes ADD CONSTRAINT athletes_avatar_chosen_complete
  CHECK ((avatar_chosen_by_user_id IS NULL) = (avatar_chosen_at IS NULL)) NOT VALID;
