-- SI20 (e): what a family answered on the academy's own questions in the website's registration form
-- used to be copied into the lead's activity text, a wider audience than the PII table allows (an
-- academy can ask about allergies). The answers now sit in one column of the lead, with the version of
-- the questions they were given to, and are copied into `registrations.form_answers` when a request
-- comes from that lead. The column goes with the lead (purged 12 months after its last change, with
-- member erasure and tenant erasure as for every lead column). `leads` is tenant-owned: RLS ENABLE +
-- FORCE with the tenant policy already; a column adds no table and no policy.
-- Number 20: 19 is the highest at the time of writing; re-check at merge.
ALTER TABLE leads ADD COLUMN website_answers jsonb NULL;
