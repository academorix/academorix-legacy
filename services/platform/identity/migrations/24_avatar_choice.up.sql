-- identity: the character face a member chose for their default avatar (docs/standards/ui.md,
-- "Avatars"). A short id from the allow-list in @academorix/domain (AVATAR_FACE_IDS), checked in
-- code before the write; the format check here only keeps anything else out of the column. NULL
-- = the face picked from their id. A preference, global like "user"; written only by the member
-- themself (PATCH /identity/me/avatar) and cleared by the account erase job.
ALTER TABLE "user" ADD COLUMN IF NOT EXISTS "avatarChoice" text;
ALTER TABLE "user" DROP CONSTRAINT IF EXISTS user_avatar_choice_format;
ALTER TABLE "user" ADD CONSTRAINT user_avatar_choice_format
  CHECK ("avatarChoice" IS NULL OR "avatarChoice" ~ '^f[0-9]{2}$');
