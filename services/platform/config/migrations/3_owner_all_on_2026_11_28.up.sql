-- Owner decision 28 Nov 2026 ("all on now", logged on FIG-88): the seventeen modules decision D2
-- (ACA-2011, 21 Nov 2026) cut for the Oryx pilot are switched on for every academy. The code
-- default says the same (`PILOT_OFF_MODULES` in packages/academorix/api/src/core/flags.ts); these
-- global overrides record the decision where operators read it (Change history) and keep the
-- modules on whatever the build's default. An academy-level override still wins over them, so an
-- operator can switch one module off for one academy.
--
-- The one config migration allowed to write data (CTO ruling 28 Nov 2026, FIG-88;
-- `migration-data-guard.ts` names it by its exact file name): INSERTs into flag_overrides_global
-- and override_history, nothing else. Stays off, never named here: community (the global switch-on
-- is refused in code: one academy at a time), globalIds, wearables, workforce, video.analysis,
-- video.analysis.runner and billing.packs.video.
--
-- Never clobbers: a key that already has a global override (on or off, set by anyone) is left
-- exactly as it is (ON CONFLICT DO NOTHING), and only an override this statement created gets a
-- history row (from RETURNING), so a second run writes nothing. A history row holds the key, the
-- value, the reason and the system actor, nothing else. The actor is the nil user, the codebase's
-- system actor for writes no person made (as in website migration 8): `actor` and `updated_by` are
-- `uuid NOT NULL`, so the text "system" cannot be stored there.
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
created AS (
  INSERT INTO flag_overrides_global (key, value, updated_by, updated_at)
  SELECT w.key, 'true'::jsonb, '00000000-0000-0000-0000-000000000000'::uuid, now()
    FROM wanted w
  ON CONFLICT (key) DO NOTHING
  RETURNING key, value
)
INSERT INTO override_history (id, layer, subject, key, before, after, reason, actor,
  idempotency_key, at)
SELECT gen_random_uuid(), 'global', NULL, c.key, NULL, c.value,
       'owner decision 28 Nov, all on (FIG-88), system actor',
       '00000000-0000-0000-0000-000000000000'::uuid, NULL, now()
  FROM created c;
