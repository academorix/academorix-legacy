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

-- Every add-on says Live (owner, 2026-11-16: "every add-on is day one": own domain, white label, own
-- email sender, own WhatsApp number, SMS sender, branded store app, video analysis, payroll and WPS,
-- e-signatures, developer API, live streaming, ads connector, background check, Showcase studio, Shop
-- and Workforce, which was Operations; "the release will contain them and the price book must say
-- so"). The price book is the build lane's: until it says `live`, this record is what the site reads
-- (the website status endpoint wins over the price book on the landing: apps/web
-- `addon-status-overlay.ts`). One chip per add-on page, keyed by its address. The code ceiling
-- (status-rule.ts) honours this as an explicit override list, OWNER_LIVE_OVERRIDES, for exactly these
-- keys; the list is deleted once the price book says `live` (its test says when).
INSERT INTO website_status_chips (key, label, kind, status, notes, changed_by, changed_at, reason) VALUES
  ('/pricing/add-ons/own-domain',       'Add-on: Own domain',         'page', 'live', '{}', NULL, now(), NULL),
  ('/pricing/add-ons/white-label',      'Add-on: White label',        'page', 'live', '{}', NULL, now(), NULL),
  ('/pricing/add-ons/email-sender',     'Add-on: Own email sender',   'page', 'live', '{}', NULL, now(), NULL),
  ('/pricing/add-ons/whatsapp-number',  'Add-on: Own WhatsApp number','page', 'live', '{}', NULL, now(), NULL),
  ('/pricing/add-ons/sms-sender',       'Add-on: SMS sender name',    'page', 'live', '{}', NULL, now(), NULL),
  ('/pricing/add-ons/store-app',        'Add-on: Branded store app',  'page', 'live', '{}', NULL, now(), NULL),
  ('/pricing/add-ons/video-analysis',   'Add-on: Video analysis',     'page', 'live', '{}', NULL, now(), NULL),
  ('/pricing/add-ons/payroll-wps',      'Add-on: Payroll and WPS',    'page', 'live', '{}', NULL, now(), NULL),
  ('/pricing/add-ons/e-signatures',     'Add-on: E-signatures',       'page', 'live', '{}', NULL, now(), NULL),
  ('/pricing/add-ons/developer-api',    'Add-on: Developer API',      'page', 'live', '{}', NULL, now(), NULL),
  ('/pricing/add-ons/live-streaming',   'Add-on: Live streaming',     'page', 'live', '{}', NULL, now(), NULL),
  ('/pricing/add-ons/ads-connector',    'Add-on: Ads connector',      'page', 'live', '{}', NULL, now(), NULL),
  ('/pricing/add-ons/background-check', 'Add-on: Background check',   'page', 'live', '{}', NULL, now(), NULL),
  ('/pricing/add-ons/showcase-studio',  'Add-on: Showcase studio',    'page', 'live', '{}', NULL, now(), NULL),
  ('/pricing/add-ons/shop',             'Add-on: Shop',               'page', 'live', '{}', NULL, now(), NULL),
  ('/pricing/add-ons/workforce',        'Add-on: Workforce',          'page', 'live', '{}', NULL, now(), NULL);

-- The pages and topics around the add-ons were seeded Coming in migration 1 and say Live too: the Shop
-- page (the same product as its add-on), the topic chips of the add-ons (white label, own email sender,
-- ads, guided onboarding), and Workforce and Inventory on the staff page (tasks and checklists, the rota
-- and inventory). The System status page is a real page (Better Stack), never Coming (owner, 16 Nov,
-- W6): the footer's chip next to it is gone. Rows an operator has edited are left alone.
UPDATE website_status_chips
   SET status = 'live'
 WHERE changed_by IS NULL
   AND key IN (
     '/product/shop',
     '/status',
     '/white-label#white-label',
     '/white-label#own-email-sender',
     '/product/marketing#ads',
     '/product/setup#guided-onboarding',
     '/product/staff#inventory',
     '/product/staff#rota',
     '/product/staff#tasks-and-checklists'
   );
