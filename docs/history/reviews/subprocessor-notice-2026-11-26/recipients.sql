-- Recipient list for the 30-day sub-processor notice (ACA-2266): Sentry, Google FCM, Apple APNs.
--
-- READ ONLY. Run against the tenancy database of each production environment (today: Google Cloud
-- Doha) by the person the owner names. It returns academy ids and counts only: no name, no email,
-- no person. The email addresses are looked up at send time by the sending tool, never written
-- into this folder.
--
-- Who is a party to the DPA: the Terms of Service say "The Data Processing Agreement (DPA), the
-- Privacy Policy and any Order Form form part of these Terms" (docs/legal/v1.0/terms.en.md), so
-- every academy that signed up has the DPA. The code keeps no record of WHICH version of the
-- Terms or DPA an academy accepted (the sign-up form only links the Terms and Privacy Policy:
-- apps/console/src/components/signup/account-step.tsx). So the list is every real academy,
-- and counsel decides whether academies that joined on DPA v1.0 (which already names the three
-- processors in Annex C) are left out (question 1 in the notice file).
--
-- Left out: the App Store review academy (is_demo), test copies (sandbox_of), and academies that
-- are erased or being erased.

-- 1. The list: one row per academy.
SELECT
  t.id                                   AS tenant_uuid,      -- public id is ten_… (encodePublicId)
  t.status                               AS status,           -- active | setup | suspended
  COALESCE(t.default_locale, 'en')       AS notice_language,  -- en | ar: which version to send
  t.country                              AS country,          -- ISO 3166-1 alpha-2
  t.created_at::date                     AS joined_on,
  (t.live_at IS NOT NULL)                AS is_live
FROM tenants t
WHERE t.is_demo = false
  AND t.sandbox_of IS NULL
  AND t.erased_at IS NULL
  AND t.status NOT IN ('erasing', 'erased')
ORDER BY t.created_at;

-- Founding Academies are listed by query 3. founding_offer_grants.tenant_id holds the PUBLIC id
-- (ten_…), which code encodes from the uuid (packages/figentra/db/src/public-id.ts), so the two
-- lists are matched in the record sheet, not in SQL.

-- 2. The counts for the record.
SELECT
  count(*)                                                    AS academies,
  count(*) FILTER (WHERE t.status = 'active')                 AS active,
  count(*) FILTER (WHERE t.status = 'setup')                  AS in_setup,
  count(*) FILTER (WHERE t.status = 'suspended')              AS suspended,
  count(*) FILTER (WHERE COALESCE(t.default_locale, 'en') = 'ar') AS arabic_notice,
  count(*) FILTER (WHERE COALESCE(t.default_locale, 'en') <> 'ar') AS english_notice,
  count(*) FILTER (WHERE t.created_at < DATE '2026-12-01')    AS joined_before_dpa_v1_0
FROM tenants t
WHERE t.is_demo = false
  AND t.sandbox_of IS NULL
  AND t.erased_at IS NULL
  AND t.status NOT IN ('erasing', 'erased');

-- 3. Founding Academies (signed pilot agreement v1.7 with its own notice email, clause 11.3).
SELECT g.tenant_id AS tenant_public_id, g.offer, g.granted_at::date AS granted_on
FROM founding_offer_grants g
WHERE g.tenant_id IS NOT NULL AND g.cleared_at IS NULL
ORDER BY g.granted_at;
