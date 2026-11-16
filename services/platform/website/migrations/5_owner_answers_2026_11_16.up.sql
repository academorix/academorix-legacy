-- Owner answers of 2026-11-16 (landing build), applied to the seeds. Rows an operator has already
-- edited (`changed_by` set) are left alone.
--
-- Providers. WhatsApp, Resend and Google Calendar need no row change: their product status is read
-- from the code (provider-catalogue.ts). Stripe and Cloudflare are subprocessors of ours (yes); where
-- they process is NOT known, so the location stays empty (it is listed in the Ops "owner gaps" report
-- until the owner fills it). Resend is our own email provider (already a subprocessor); "connect your
-- own Resend account" is a separate, Coming entry (`resend_byo`). Intercom stays a Coming support
-- desk, never a subprocessor of ours.
UPDATE website_providers
   SET subprocessor = true,
       purpose = '{"en":"Processes card payments and payouts for academies."}'
 WHERE key = 'stripe' AND changed_by IS NULL;

UPDATE website_providers
   SET subprocessor = true,
       purpose = '{"en":"Delivers and protects the Academorix website."}'
 WHERE key = 'cloudflare' AND changed_by IS NULL;

UPDATE website_providers
   SET wording = '{"en":"Our email provider: sends Academorix email."}'
 WHERE key = 'resend' AND changed_by IS NULL;

INSERT INTO website_providers (key, show_on_site, wording, subprocessor, processing_location, purpose, changed_by, changed_at)
VALUES ('resend_byo', true, '{"en":"Connect your own Resend account. Coming."}', false, NULL, '{}', NULL, now());

-- The founding announcement bar never shows on the page its link leads to: /founding is excluded
-- (it targeted only the home page; the exclusion makes the rule explicit and survives a wider target).
-- The public endpoint also drops a bar whose link equals the requested page (public.ts).
UPDATE website_promotions
   SET targets = '{"mode":"paths","groups":[],"paths":["/"],"excludePaths":["/founding"]}'
 WHERE key = 'founding_announcement'
   AND targets = '{"mode":"paths","groups":[],"paths":["/"],"excludePaths":[]}'::jsonb;

-- Add-ons say Live (owner, 2026-11-16: own domain, payroll and WPS, Shop, Operations; "the release
-- will contain them and the price book must say so"). The price book is the build lane's: until it
-- says `live`, this record is what the site reads (the website status endpoint wins over the price
-- book on the landing: apps/web `addon-status-overlay.ts`). One chip per add-on page, keyed by its
-- address. The code ceiling (status-rule.ts) honours this as an explicit override list, OWNER_LIVE_OVERRIDES, for
-- exactly these four keys; the list is deleted once the price book says `live` (its test says when).
INSERT INTO website_status_chips (key, label, kind, status, notes, changed_by, changed_at, reason) VALUES
  ('/pricing/add-ons/own-domain',  'Add-on: Own domain',      'page', 'live', '{}', NULL, now(), NULL),
  ('/pricing/add-ons/payroll-wps', 'Add-on: Payroll and WPS', 'page', 'live', '{}', NULL, now(), NULL),
  ('/pricing/add-ons/shop',        'Add-on: Shop',            'page', 'live', '{}', NULL, now(), NULL),
  ('/pricing/add-ons/operations',  'Add-on: Operations',      'page', 'live', '{}', NULL, now(), NULL);

-- The Shop product page says the same as its add-on (it was seeded Coming).
UPDATE website_status_chips
   SET status = 'live'
 WHERE key = '/product/shop' AND changed_by IS NULL;
