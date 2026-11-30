-- Provider site fields, from the owner's rules (2026-11-15). The product status is NOT stored: it is
-- read from the code (provider-catalogue.ts) so an operator can never edit it. "Subprocessor" is true
-- only where the owner said so (AI through Anthropic and Amazon Bedrock, push through Expo, email
-- through Resend, hosting on AWS). Self-hosted Chatwoot, Twenty and GlitchTip are not outside
-- processors; Intercom is not a subprocessor of Academorix. Stripe, Unifonic, Twilio, WhatsApp and
-- Cloudflare are left false until the owner confirms (owner step, see README).
INSERT INTO website_providers (key, show_on_site, wording, subprocessor, processing_location, purpose, changed_by, changed_at) VALUES
  ('stripe',         true,  '{}', false, NULL, '{}', NULL, now()),
  ('unifonic',       true,  '{}', false, NULL, '{}', NULL, now()),
  ('twilio',         true,  '{}', false, NULL, '{}', NULL, now()),
  ('whatsapp',       true,  '{}', false, NULL, '{}', NULL, now()),
  ('resend',         true,  '{}', true,  NULL, '{"en":"Sends email for Academorix."}', NULL, now()),
  ('expo',           true,  '{}', true,  NULL, '{"en":"Delivers push notifications to the mobile app."}', NULL, now()),
  ('quickbooks',     true,  '{}', false, NULL, '{}', NULL, now()),
  ('xero',           true,  '{}', false, NULL, '{}', NULL, now()),
  ('odoo',           true,  '{}', false, NULL, '{}', NULL, now()),
  ('zoho',           false, '{}', false, NULL, '{}', NULL, now()),
  ('intercom',       true,  '{}', false, NULL, '{}', NULL, now()),
  ('zendesk',        true,  '{}', false, NULL, '{}', NULL, now()),
  ('freshdesk',      true,  '{}', false, NULL, '{}', NULL, now()),
  ('tawk_to',        true,  '{}', false, NULL, '{}', NULL, now()),
  ('chatwoot',       false, '{}', false, NULL, '{"en":"Self-hosted support chat."}', NULL, now()),
  ('uae_pass',       true,  '{}', false, NULL, '{}', NULL, now()),
  ('zapier',         true,  '{}', false, NULL, '{}', NULL, now()),
  ('webhooks_api',   true,  '{}', false, NULL, '{}', NULL, now()),
  ('google_calendar',true,  '{}', false, NULL, '{}', NULL, now()),
  ('footbar',        true,  '{}', false, NULL, '{}', NULL, now()),
  ('meta',           true,  '{}', false, NULL, '{}', NULL, now()),
  ('tiktok',         true,  '{}', false, NULL, '{}', NULL, now()),
  ('snapchat',       false, '{}', false, NULL, '{}', NULL, now()),
  ('buffer',         false, '{}', false, NULL, '{}', NULL, now()),
  ('youtube',        false, '{}', false, NULL, '{}', NULL, now()),
  ('anthropic',      true,  '{}', true,  'EU or US (AI processing exception)', '{"en":"Runs Academorix AI."}', NULL, now()),
  ('amazon_bedrock', true,  '{}', true,  'EU or US (AI processing exception)', '{"en":"Runs Academorix AI."}', NULL, now()),
  ('aws',            true,  '{}', true,  'UAE (AWS me-central-1)', '{"en":"Hosts Academorix and its data."}', NULL, now()),
  ('cloudflare',     true,  '{}', false, NULL, '{}', NULL, now()),
  ('twenty',         false, '{}', false, NULL, '{"en":"Self-hosted CRM."}', NULL, now()),
  ('glitchtip',      false, '{}', false, NULL, '{"en":"Self-hosted error reports."}', NULL, now());

-- Today's founding announcement bar (apps/academorix/landing/lib/marketing/content/docs/land/founding.ts, `bar`), as a
-- DRAFT. Only English exists in the content store; Arabic and Russian wait for an operator. No start
-- date, so it cannot go live by accident. Making it live is an owner step: set a start, submit, a
-- second operator approves.
INSERT INTO website_promotions (id, key, revision, name, kind, copy, link_href, targets, starts_at, ends_at,
  priority, live_source, offer_key, state, created_by, created_at, updated_at)
VALUES (
  '0192f0a0-0000-7000-8000-000000000001', 'founding_announcement', 1, 'Founding academies announcement bar',
  'announcement_bar',
  '{"en":{"tag":"Founding","text":"Founding academies: {plan} at {price} a month for {months} months, by invitation. {placesLeft} places left.","linkLabel":"See the offer","dismissLabel":"Dismiss the founding academies announcement","ariaLabel":"Announcement"}}',
  '/founding',
  '{"mode":"paths","groups":[],"paths":["/"],"excludePaths":[]}',
  NULL, NULL, 100, 'founding_places_left', 'founding_2026', 'draft', NULL, now(), now());
