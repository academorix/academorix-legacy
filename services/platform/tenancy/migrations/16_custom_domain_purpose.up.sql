-- Custom domains serve either the academy's console (ADR-0014) or its public website
-- (ADR-0021, row 15.22). Existing rows are console domains.
ALTER TABLE custom_domains ADD COLUMN purpose text NOT NULL DEFAULT 'console'
  CHECK (purpose IN ('console', 'website'));

-- Host → academy lookup for the public website (tenancy/site-host.ts): a *verified* hostname is
-- public by nature (it is in DNS), so a transaction that sets `app.domain_lookup` may read the
-- verified rows of any academy — never pending ones. The lookup query also filters
-- `status = 'verified'` and `purpose = 'website'` itself (two layers).
CREATE POLICY custom_domains_verified_lookup ON custom_domains FOR SELECT
  USING (status = 'verified' AND current_setting('app.domain_lookup', true) = 'on');
