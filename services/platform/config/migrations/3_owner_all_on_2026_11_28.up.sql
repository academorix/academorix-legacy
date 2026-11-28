-- Owner decision 28 Nov 2026 ("all on now", logged on FIG-88): the seventeen modules decision D2
-- (ACA-2011, 21 Nov 2026) cut for the Oryx pilot are switched on for every academy. The code
-- default says the same (`PILOT_OFF_MODULES` in packages/academorix/api/src/flags.ts); these
-- global overrides record the decision where operators read it (Change history) and keep the
-- modules on whatever the build's default. An academy-level override still wins over them, so an
-- operator can switch one module off for one academy.
--
-- The only data a config migration writes (`migrations.test.ts`): one global override per key and
-- its history row, nothing else. Stays off, never named here: community (the global switch-on is
-- refused in code: one academy at a time), globalIds, wearables, workforce, video.analysis,
-- video.analysis.runner and billing.packs.video.
--
-- Idempotent: a key already overridden to true is left alone (no write, no history row), so a
-- second run changes nothing; a key stored as false or absent is set to true and gets exactly one
-- history row with what it was before. The actor is the nil user, the codebase's system actor for
-- writes no person made (as in website migration 8).
WITH wanted (key) AS (
  VALUES
    ('messages'),
    ('payments'),
    ('expenses'),
    ('financeOps'),
    ('payroll'),
    ('bookings'),
    ('privateSessions'),
    ('goals'),
    ('performance'),
    ('pathways'),
    ('awards'),
    ('studio'),
    ('competition'),
    ('trials'),
    ('enrollment'),
    ('marketing'),
    ('identityDocuments')
),
changed AS (
  SELECT w.key, g.value AS before
    FROM wanted w
    LEFT JOIN flag_overrides_global g ON g.key = w.key
   WHERE g.value IS DISTINCT FROM 'true'::jsonb
),
history AS (
  INSERT INTO override_history (id, layer, subject, key, before, after, reason, actor,
    idempotency_key, at)
  SELECT gen_random_uuid(), 'global', NULL, c.key, c.before, 'true'::jsonb,
         'owner decision 28 Nov, all on (FIG-88)',
         '00000000-0000-0000-0000-000000000000'::uuid, NULL, now()
    FROM changed c
)
INSERT INTO flag_overrides_global (key, value, updated_by, updated_at)
SELECT c.key, 'true'::jsonb, '00000000-0000-0000-0000-000000000000'::uuid, now()
  FROM changed c
ON CONFLICT (key) DO UPDATE
  SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = EXCLUDED.updated_at
  WHERE flag_overrides_global.value IS DISTINCT FROM EXCLUDED.value;
