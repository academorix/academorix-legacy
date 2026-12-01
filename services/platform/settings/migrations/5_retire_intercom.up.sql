-- The owner declined Intercom on 23 Nov 2026 (its data is stored in the United States); support
-- runs on Zoho Desk (CTO ruling 30 Nov 2026, ACA-2884). The `support.chat.provider` option
-- "intercom" left the support Definitions File, and with it every setting that only the Intercom
-- chat read: the academy switch `support.chat.enabled`, the mobile switch `support.chat.mobile`,
-- the guardian's own `support.chat.consent`, and the workspace settings `support.intercom.appId`
-- and `support.intercom.region`. A stored value for any of them falls back to the Registry default:
-- the provider reads "none" (in-app support only), the five retired keys are no longer read at all.
--
-- Each such value is reset the way the write path resets one (write.ts `persistPlatform` /
-- `persistScope` / `persistUser` with `reset`): the row stays as a tombstone (value NULL, cleared,
-- and on the platform and academy layers not enforced), its version goes up by one and it takes the
-- next `settings_seq`, so every Effective Set version that read it moves (the deploy that runs this
-- starts every service with an empty settings cache). Each reset leaves one history row (before =
-- the old value, after = NULL) with the system actor `system:retire-intercom`; the platform layer
-- also keeps the reason (user rows carry none, as in migration 3). The consent's earlier history
-- rows stay as they are: they remain the record of who agreed and when. Every other key and the
-- provider value "none" are left exactly as they are. Idempotent: a second run finds only
-- tombstones and writes nothing.
--
-- The provider and the workspace settings are platform-scope only and the consent is user-scope
-- only, so the academy layer should hold only `support.chat.enabled`; it is swept for every retired
-- key all the same, so a value written there by hand falls back too. scope_values is read under the
-- migration bypass policy, and each academy's history row is written with that academy as
-- `app.tenant_id` (value_history has no bypass policy: it stays append-only per academy). Both
-- settings are local to this migration's transaction.

-- Platform layer (global by design: no RLS).
WITH old AS (
  SELECT key, value
    FROM platform_values
   WHERE NOT cleared
     AND ((key = 'support.chat.provider' AND value = '"intercom"'::jsonb)
          OR key IN ('support.chat.enabled', 'support.chat.mobile', 'support.chat.consent',
                     'support.intercom.appId', 'support.intercom.region'))
     FOR UPDATE
),
reset AS (
  UPDATE platform_values p
     SET value = NULL,
         cleared = true,
         enforced = false,
         version = p.version + 1,
         seq = nextval('settings_seq'),
         updated_by = 'system:retire-intercom',
         updated_at = now()
    FROM old
   WHERE p.key = old.key
  RETURNING p.key, p.version, old.value AS before
)
INSERT INTO global_history (id, layer, ref, key, before, after, version, actor, reason, at)
SELECT gen_random_uuid(), 'platform', '', r.key, r.before, NULL, r.version,
       'system:retire-intercom', 'Intercom declined: support runs on Zoho Desk (ACA-2884)', now()
  FROM reset r;

-- Member layer (global by design: no RLS; one row per member and key).
WITH old AS (
  SELECT user_id, key, value
    FROM user_values
   WHERE NOT cleared
     AND ((key = 'support.chat.provider' AND value = '"intercom"'::jsonb)
          OR key IN ('support.chat.enabled', 'support.chat.mobile', 'support.chat.consent',
                     'support.intercom.appId', 'support.intercom.region'))
     FOR UPDATE
),
reset AS (
  UPDATE user_values u
     SET value = NULL,
         cleared = true,
         version = u.version + 1,
         seq = nextval('settings_seq'),
         updated_at = now()
    FROM old
   WHERE u.user_id = old.user_id
     AND u.key = old.key
  RETURNING u.user_id, u.key, u.version, old.value AS before
)
INSERT INTO global_history (id, layer, ref, key, before, after, version, actor, reason, at)
SELECT gen_random_uuid(), 'user', r.user_id::text, r.key, r.before, NULL, r.version,
       'system:retire-intercom', NULL, now()
  FROM reset r;

-- Academy layer (RLS ENABLE + FORCE).
DO $$
DECLARE
  retired record;
BEGIN
  PERFORM set_config('app.bypass_rls', 'on', true);
  FOR retired IN
    SELECT tenant_id, scope_kind, scope_ref, key, value, version
      FROM scope_values
     WHERE NOT cleared
       AND ((key = 'support.chat.provider' AND value = '"intercom"'::jsonb)
            OR key IN ('support.chat.enabled', 'support.chat.mobile', 'support.chat.consent',
                       'support.intercom.appId', 'support.intercom.region'))
     ORDER BY tenant_id, scope_kind, scope_ref, key
       FOR UPDATE
  LOOP
    UPDATE scope_values
       SET value = NULL,
           cleared = true,
           enforced = false,
           version = retired.version + 1,
           seq = nextval('settings_seq'),
           updated_by = 'system:retire-intercom',
           updated_at = now()
     WHERE tenant_id = retired.tenant_id
       AND scope_kind = retired.scope_kind
       AND scope_ref = retired.scope_ref
       AND key = retired.key;
    PERFORM set_config('app.tenant_id', retired.tenant_id::text, true);
    INSERT INTO value_history (id, tenant_id, scope_kind, scope_ref, key, before, after, version, actor, at)
    VALUES (gen_random_uuid(), retired.tenant_id, retired.scope_kind, retired.scope_ref, retired.key,
            retired.value, NULL, retired.version + 1, 'system:retire-intercom', now());
  END LOOP;
  PERFORM set_config('app.tenant_id', '', true);
  PERFORM set_config('app.bypass_rls', '', true);
END $$;
