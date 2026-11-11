-- identity: the member's character avatar becomes a small object of preset ids (style, head,
-- skin, hair, expression, extras; docs/standards/ui.md, "Avatars"), checked against the allow-list
-- in @academorix/domain (parseAvatarConfig) before every write; the checks here only keep anything
-- that is not a small object out of the column. NULL = the member's default. Global like "user";
-- written only by the member themself (PATCH /identity/me/avatar), cleared by the account erase.
ALTER TABLE "user" ADD COLUMN IF NOT EXISTS "avatar" jsonb;
ALTER TABLE "user" DROP CONSTRAINT IF EXISTS user_avatar_shape;
ALTER TABLE "user" ADD CONSTRAINT user_avatar_shape
  CHECK ("avatar" IS NULL OR (jsonb_typeof("avatar") = 'object' AND pg_column_size("avatar") < 1024));

-- The first set's face ids (migration 24) become the parts they were made of. The same table is
-- in @academorix/domain (avatarConfigFromChoice), which also reads any id this misses.
UPDATE "user" u SET "avatar" = m.config
  FROM (VALUES
    ('f01', '{"head":"round","hair":"short","skin":"s3","extras":["tone-black"]}'::jsonb),
    ('f02', '{"head":"oval","hair":"long-straight","skin":"s2","extras":["tone-brown"]}'::jsonb),
    ('f03', '{"head":"square","hair":"crop","skin":"s5","extras":["tone-black"]}'::jsonb),
    ('f04', '{"head":"taper","hair":"hijab","skin":"s4"}'::jsonb),
    ('f05', '{"head":"round","hair":"curly","skin":"s6","extras":["tone-black"]}'::jsonb),
    ('f06', '{"head":"oval","hair":"bun","skin":"s4","extras":["tone-black"]}'::jsonb),
    ('f07', '{"head":"square","hair":"bald","skin":"s3"}'::jsonb),
    ('f08', '{"head":"taper","hair":"cap","skin":"s2"}'::jsonb),
    ('f09', '{"head":"round","hair":"bob","skin":"s5","extras":["tone-grey"]}'::jsonb),
    ('f10', '{"head":"oval","hair":"ponytail","skin":"s3","extras":["tone-brown"]}'::jsonb),
    ('f11', '{"head":"square","hair":"side-part","skin":"s6","extras":["tone-grey"]}'::jsonb),
    ('f12', '{"head":"oval","hair":"hijab","skin":"s2"}'::jsonb),
    ('f13', '{"head":"round","hair":"cap","skin":"s5"}'::jsonb),
    ('f14', '{"head":"taper","hair":"side-part","skin":"s4","extras":["tone-brown"]}'::jsonb),
    ('f15', '{"head":"oval","hair":"bald","skin":"s6"}'::jsonb),
    ('f16', '{"head":"square","hair":"long-straight","skin":"s4","extras":["tone-black"]}'::jsonb)
  ) AS m(face, config)
  WHERE u."avatarChoice" = m.face AND u."avatar" IS NULL;
UPDATE "user" SET "avatarChoice" = NULL WHERE "avatar" IS NOT NULL;
