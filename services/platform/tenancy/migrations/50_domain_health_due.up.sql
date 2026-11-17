-- The daily health sweep reads only the domains that are due (finding 87, wave 16). Number 49.
--
-- `domainHealthSweep` used to read every row of `custom_domain_index` (first 5000, live or not) and
-- load each one under its academy to find out whether it was live. Now `health_due_at` says it:
--   NULL        not a live domain (added, verifying, demoted, or removed with its row)
--   a time      a LIVE domain, its next daily look is due then. Set to now when the domain goes
--               live (`refreshDomain`), to the start of the next UTC day after each look (so the
--               02:00 UTC cron meets every live domain once a day, as before), cleared on demote.
-- The sweep reads `WHERE health_due_at <= now()` in pages ordered by `(health_due_at, domain_id)`
-- with a cursor on that pair. Routing data only, like the rest of the index: no PII.
ALTER TABLE custom_domain_index ADD COLUMN health_due_at timestamptz NULL;
CREATE INDEX custom_domain_index_health_due ON custom_domain_index (health_due_at, domain_id)
  WHERE health_due_at IS NOT NULL;

-- Domains that are live today are due at the next sweep (custom_domains is under FORCE RLS: the
-- migration-bypass clause of migration 19, switched off again).
SELECT set_config('app.bypass_rls', 'on', false);
UPDATE custom_domain_index i SET health_due_at = now()
  FROM custom_domains d
 WHERE d.id = i.domain_id AND d.live_at IS NOT NULL AND d.status = 'verified';
SELECT set_config('app.bypass_rls', '', false);
