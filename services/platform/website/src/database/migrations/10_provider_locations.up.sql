-- Provider processing locations read from each provider's own published page (ACA-1088; CTO decision of
-- 26 Nov 2026 on the owner's "apply all recommendations"; the CTO confirms in place of the owner). The text,
-- the page it was read from and the date it was read are in provider-locations.ts (`LOCATION_FROM_SOURCE`);
-- its test checks that each location below is the same text, so Ops can show the source next to it.
--
-- Only a row nobody has written a location into is filled: a row an operator edited (`changed_by` set) or
-- one that already has a location is left alone. Idempotent: a second run changes nothing. It writes no
-- `website_changes` row (no operator made it) and leaves `changed_by` NULL, as migrations 5 and 7 do.
-- Stripe and Cloudflare are not part of this decision and stay in the Ops "owner gaps". Intercom has no
-- provider row (migration 6), so its location lives in provider-locations.ts only.
UPDATE website_providers
   SET processing_location = 'United States (account data and logs); email sent from Ireland (AWS eu-west-1)'
 WHERE key = 'resend' AND changed_by IS NULL AND processing_location IS NULL;

UPDATE website_providers
   SET processing_location = 'UAE with Cloud API local storage (AE); contact data and transit in Meta''s data centres'
 WHERE key = 'whatsapp' AND changed_by IS NULL AND processing_location IS NULL;

UPDATE website_providers
   SET processing_location = 'Google''s global data centres (no region choice for Calendar)'
 WHERE key = 'google_calendar' AND changed_by IS NULL AND processing_location IS NULL;
