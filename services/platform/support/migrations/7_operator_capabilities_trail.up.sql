-- Ops auth hardening (ADR-0015 follow-up).
--
-- 1. Finer roster capabilities. `support` used to carry every operator write; flags, platform
--    settings and the platform banner now need `platform_config`, and plan / trial / credit /
--    founding offer / unpaid-subscription holds / billing-country reviews need `billing`.
--    So nobody loses access silently, every operator who holds `support` today is given both new
--    capabilities here, with one `operator_roster_changes` row each (changed_by NULL = this
--    migration). A roster holder takes them away again from the Operators screen where they are
--    not needed. `roster`, `verification_review` and `releases` are unchanged.
INSERT INTO operator_roster_changes (id, user_id, change, capabilities, changed_by, reason, changed_at)
SELECT gen_random_uuid(),
       r.user_id,
       'changed',
       r.capabilities || ARRAY(
         SELECT c FROM unnest(ARRAY['platform_config', 'billing']) AS c
         WHERE NOT (c = ANY (r.capabilities))),
       NULL,
       'Migration 7: support holders keep flag, platform setting and billing writes under the new platform_config and billing capabilities',
       now()
FROM operator_roster r
WHERE 'support' = ANY (r.capabilities)
  AND NOT (r.capabilities @> ARRAY['platform_config', 'billing']);

UPDATE operator_roster r
SET capabilities = r.capabilities || ARRAY(
  SELECT c FROM unnest(ARRAY['platform_config', 'billing']) AS c
  WHERE NOT (c = ANY (r.capabilities)))
WHERE 'support' = ANY (r.capabilities)
  AND NOT (r.capabilities @> ARRAY['platform_config', 'billing']);

-- 2. The operator trail keeps what changed, not only a sentence: the key the action was about (a
--    flag key, a setting key, `release.<platform>`, `platform.status`) and the value before and
--    after (masked by the owning service where the key is sensitive). Still global by design and
--    read by operator routes only; the "Change history" view filters on key, academy and actor.
ALTER TABLE operator_tenant_log
  ADD COLUMN subject_key text NULL,
  ADD COLUMN before jsonb NULL,
  ADD COLUMN after jsonb NULL;
CREATE INDEX IF NOT EXISTS operator_tenant_log_subject_idx
  ON operator_tenant_log (subject_key, created_at DESC) WHERE subject_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS operator_tenant_log_operator_idx
  ON operator_tenant_log (operator_user_id, created_at DESC);
