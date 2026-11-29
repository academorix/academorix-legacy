-- The character avatar chosen for an athlete (docs/standards/ui.md, "Avatars"): a small object of
-- preset ids (style, head, skin, hair, expression, background, extras), checked against the
-- allow-list in @academorix/domain (parseAvatarConfig) before every write; the checks here only
-- keep anything that is not a small object out of the column. NULL = the athlete's default.
-- A preference, never a photo or a likeness. Tenant-owned like the rest of the row: the table's
-- RLS (ENABLE + FORCE, tenant policy) is unchanged. Written only by the athlete's guardians and
-- the athlete themself (PATCH /people/athletes/:id/avatar).
ALTER TABLE athletes ADD COLUMN IF NOT EXISTS avatar jsonb NULL;
ALTER TABLE athletes DROP CONSTRAINT IF EXISTS athletes_avatar_shape;
ALTER TABLE athletes ADD CONSTRAINT athletes_avatar_shape
  CHECK (avatar IS NULL OR (jsonb_typeof(avatar) = 'object' AND pg_column_size(avatar) < 1024));
