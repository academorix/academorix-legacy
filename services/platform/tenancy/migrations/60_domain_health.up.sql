-- Custom domains: who added one, what the check found, the certificate's end, the hub's main
-- address and the daily health of a live domain (sites revamp wave 3h, 15 Nov 2026; boards
-- EditorHubDomain, EditorDomain). Number 47.
--
--   created_by_name           the name of the member who added it, as it was then ("Added … by
--                             Mariam Saleh"); never an address
--   found_cname               what the last check found at the routing name when it pointed
--                             elsewhere ("It points to parking.registrar.example instead")
--   certificate_valid_until   when the certificate ends (Cloudflare reports it); "Valid until …"
--   is_main                   a hub's main address: the free `<slug>` address forwards to it once
--                             it is live (at most one per hub)
--   health_*                  the daily check of a LIVE domain: healthy, or needs attention with its
--                             problem and what was found; `grace_until` is the day the domain stops
--                             serving if the problem is still there ("still opens until 28 Nov")
--   live_notified_at,
--   attention_notified_at     each mail goes once per change
-- custom_domain_index.watch_until: the background re-check runs until then (14 days from the add,
-- or from the owner's last "Check now"), then pauses until the owner presses it again.
ALTER TABLE custom_domains
  ADD COLUMN created_by_name          text NULL,
  ADD COLUMN found_cname              text NULL,
  ADD COLUMN certificate_valid_until  timestamptz NULL,
  ADD COLUMN is_main                  boolean NOT NULL DEFAULT false,
  ADD COLUMN health                   text NULL CHECK (health IN ('healthy', 'attention')),
  ADD COLUMN health_checked_at        timestamptz NULL,
  ADD COLUMN health_problem           text NULL CHECK (health_problem IN
    ('txt_missing', 'txt_mismatch', 'not_routed', 'certificate_failed')),
  ADD COLUMN health_found             text NULL,
  ADD COLUMN attention_since          timestamptz NULL,
  ADD COLUMN grace_until              timestamptz NULL,
  ADD COLUMN live_notified_at         timestamptz NULL,
  ADD COLUMN attention_notified_at    timestamptz NULL;

-- A hub domain that is live today already serves as the canonical address: keep it so.
-- (custom_domains is under FORCE RLS: the migration-bypass clause of migration 19, switched off again.)
SELECT set_config('app.bypass_rls', 'on', false);
-- One per organisation, the oldest VERIFIED one: a pending row is never the canonical address, and two rows of
-- one organisation would fail the unique index below (follow-up 20).
UPDATE custom_domains SET is_main = true WHERE id IN (
  SELECT DISTINCT ON (hub_account_id) id FROM custom_domains
   WHERE purpose = 'hub' AND status = 'verified'
   ORDER BY hub_account_id, verified_at NULLS LAST, created_at, id
);
SELECT set_config('app.bypass_rls', '', false);
CREATE UNIQUE INDEX custom_domains_main_hub ON custom_domains (hub_account_id)
  WHERE is_main AND purpose = 'hub';

ALTER TABLE custom_domain_index ADD COLUMN watch_until timestamptz NULL;
UPDATE custom_domain_index SET watch_until = created_at + interval '14 days';
CREATE INDEX custom_domain_index_watch ON custom_domain_index (watch_until);
