-- The self-hosted Chatwoot support chat was cancelled on 29 Nov 2026; support runs on Zoho Desk
-- (CTO ruling 30 Nov 2026, ACA-2838). The `support.chat.provider` option "chatwoot" and the two
-- Chatwoot settings (`support.chatwoot.baseUrl`, `support.chatwoot.websiteToken`) left the support
-- Definitions File, so a stored value for them falls back to the Registry default: the provider
-- reads "none" (no chat), the two retired keys are no longer read at all.
--
-- Each such value is reset the way the write path resets one (write.ts `persistPlatform` /
-- `persistScope` with `reset`): the row stays as a tombstone (value NULL, cleared, not enforced),
-- its version goes up by one and it takes the next `settings_seq`, so every Effective Set version
-- that read it moves (the deploy that runs this starts every service with an empty settings
-- cache, and the support service no longer reads the two keys). Each reset leaves one history row
-- (before = the old value, after = NULL) with the system actor `system:retire-chatwoot` and, on the
-- platform layer, the reason. Every other key and every other provider value ("none", "intercom")
-- is left exactly as it is. Idempotent: a second run finds only tombstones and writes nothing.
--
-- The provider and the two keys are platform-scope only, so the academy layer should hold none of
-- them; it is swept as well, so a value written there by hand falls back too. scope_values is
-- read under the migration bypass policy, and each academy's history row is written with that
-- academy as `app.tenant_id` (value_history has no bypass policy: it stays append-only per
-- academy). Both settings are local to this migration's transaction.

-- Platform layer (global by design: no RLS).
WITH old AS (
  SELECT key, value
    FROM platform_values
   WHERE NOT cleared
     AND ((key = 'support.chat.provider' AND value = '"chatwoot"'::jsonb)
          OR key IN ('support.chatwoot.baseUrl', 'support.chatwoot.websiteToken'))
     FOR UPDATE
),
reset AS (
  UPDATE platform_values p
     SET value = NULL,
         cleared = true,
         enforced = false,
         version = p.version + 1,
         seq = nextval('settings_seq'),
         updated_by = 'system:retire-chatwoot',
         updated_at = now()
    FROM old
   WHERE p.key = old.key
  RETURNING p.key, p.version, old.value AS before
)
INSERT INTO global_history (id, layer, ref, key, before, after, version, actor, reason, at)
SELECT gen_random_uuid(), 'platform', '', r.key, r.before, NULL, r.version,
       'system:retire-chatwoot', 'Chatwoot retired: support runs on Zoho Desk (ACA-2838)', now()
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
       AND ((key = 'support.chat.provider' AND value = '"chatwoot"'::jsonb)
            OR key IN ('support.chatwoot.baseUrl', 'support.chatwoot.websiteToken'))
     ORDER BY tenant_id, scope_kind, scope_ref, key
       FOR UPDATE
  LOOP
    UPDATE scope_values
       SET value = NULL,
           cleared = true,
           enforced = false,
           version = retired.version + 1,
           seq = nextval('settings_seq'),
           updated_by = 'system:retire-chatwoot',
           updated_at = now()
     WHERE tenant_id = retired.tenant_id
       AND scope_kind = retired.scope_kind
       AND scope_ref = retired.scope_ref
       AND key = retired.key;
    PERFORM set_config('app.tenant_id', retired.tenant_id::text, true);
    INSERT INTO value_history (id, tenant_id, scope_kind, scope_ref, key, before, after, version, actor, at)
    VALUES (gen_random_uuid(), retired.tenant_id, retired.scope_kind, retired.scope_ref, retired.key,
            retired.value, NULL, retired.version + 1, 'system:retire-chatwoot', now());
  END LOOP;
  PERFORM set_config('app.tenant_id', '', true);
  PERFORM set_config('app.bypass_rls', '', true);
END $$;
