-- The interim EU hosting moves to Hetzner (ACA-4070; the owner-signed Hetzner pack, 9 Dec 2026, K3).
-- AWS in the EU cannot be used for now, so Academorix and its data are hosted with Hetzner Online GmbH in
-- Helsinki, Finland, for now; the data returns to the Gulf when service there resumes. Migration 14 is
-- frozen, so this one adds the Hetzner provider row and narrows the AWS row to the paused Gulf locations.
--
-- As migrations 5, 7, 10 and 14 do, an operator-edited AWS row (`changed_by` set) is left alone, and the
-- AWS row changes only from a seeded text (migration 2's or migration 14's). Idempotent: the insert skips
-- an existing key and a second run changes nothing. No `website_changes` row; `changed_by` stays NULL.
INSERT INTO website_providers (key, show_on_site, wording, subprocessor, processing_location, purpose, changed_by, changed_at)
VALUES (
  'hetzner', true, '{}', true,
  'EU: Helsinki, Finland (Hetzner Online GmbH), for now; the UAE, Bahrain and Saudi Arabia are paused due to current circumstances',
  '{"en":"Hosts Academorix and its data."}', NULL, now()
)
ON CONFLICT (key) DO NOTHING;

UPDATE website_providers
   SET processing_location = 'The UAE, Bahrain and Saudi Arabia (AWS), paused due to current circumstances'
 WHERE key = 'aws' AND changed_by IS NULL
   AND processing_location IN (
     'UAE (AWS me-central-1)',
     'EU: Milan, Italy (AWS eu-south-1), for now; the UAE, Bahrain and Saudi Arabia are paused due to current circumstances'
   );
