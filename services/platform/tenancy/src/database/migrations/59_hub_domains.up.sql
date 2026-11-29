-- An organisation hub on its own domain (sites revamp, 15 Nov 2026). Number 51.
--
-- The add-on store (`tenant_add_ons`) this migration first carried landed separately as migration 48
-- (P21, ACA-764), so the re-cut onto the current stack keeps only the custom domain part.
--
-- custom_domains gains the purpose `hub`: an organisation's hub page on its own domain
-- (`org-site-hub-domains.ts`). The row is stored in the academy the hub acts in (RLS as every
-- domain) and names the organisation in `hub_account_id`; the verified-lookup policy of migration
-- 16 lets the public hub read find it by host, filtered to `purpose = 'hub'` in the query too.
ALTER TABLE custom_domains DROP CONSTRAINT custom_domains_purpose_check;
ALTER TABLE custom_domains ADD CONSTRAINT custom_domains_purpose_check
  CHECK (purpose IN ('console', 'website', 'hub'));
ALTER TABLE custom_domains ADD COLUMN hub_account_id uuid NULL;
ALTER TABLE custom_domains ADD CONSTRAINT custom_domains_hub_account_check
  CHECK ((purpose = 'hub') = (hub_account_id IS NOT NULL));
CREATE INDEX custom_domains_hub_account_idx ON custom_domains (hub_account_id)
  WHERE hub_account_id IS NOT NULL;
