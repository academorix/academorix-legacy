-- assistant: backfill known_tenants (review F5). The 90-day prompt and draft purges
-- (retention.ts, jobs.ts) and the member account erasure (member-erasure.ts) walk this table.
-- It had no backfill and was written only when a draft was saved, so an academy whose members
-- only typed prompts (the launch-list capture) or joined the waitlist was never visited.
-- Ids only; the table stays global by design.
SELECT set_config('app.bypass_rls', 'on', false);
INSERT INTO known_tenants (tenant_id, first_seen_at)
  SELECT tenant_id, now() FROM (
    SELECT tenant_id FROM assistant_requests
    UNION SELECT tenant_id FROM assistant_waitlist
    UNION SELECT tenant_id FROM ai_drafts
  ) seen
  ON CONFLICT DO NOTHING;
SELECT set_config('app.bypass_rls', '', false);
