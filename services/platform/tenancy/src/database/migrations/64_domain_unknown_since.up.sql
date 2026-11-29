-- A live domain's daily look can end "unknown" (the resolver could not answer: a server failure, a
-- timeout). One such day tells nobody anything, but a host whose name can never be looked up used to be
-- retried every day for ever and never flagged. `health_unknown_since` is the first day in the current run
-- of unknown looks (NULL when the last look gave an answer); after UNKNOWN_FLAG_DAYS in a row the daily
-- check treats the host as not routed, which starts the usual notice and grace days (domain-health.ts).
-- Number 56: 51 is the highest at the time of writing; re-check at merge. A column on a tenant-owned
-- table (custom_domains: RLS ENABLE + FORCE already): no new table, no new policy.
ALTER TABLE custom_domains ADD COLUMN health_unknown_since timestamptz NULL;
