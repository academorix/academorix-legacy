-- Website leads waiting to reach the Twenty CRM (crm-twenty.ts, flag `marketing.crm.twenty`).
-- Global by design like website_leads: a website visitor has no tenant, so no tenant_id and no
-- RLS; written only by the public `submitWebsiteLead` (only while the flag is on and Twenty is
-- configured), read only by the sync job. `fields` holds the lead's business contact fields only
-- (never a free-text message). The Twenty ids are checkpoints so a retry never creates a second
-- Person or Opportunity. A row is deleted once synced; the job purges anything older than 30 days.
CREATE TABLE crm_leads (
  id              uuid PRIMARY KEY,
  kind            text NOT NULL CHECK (kind IN ('demo', 'waitlist', 'dpa', 'beta')),
  ref             text NOT NULL UNIQUE,
  email           text NOT NULL,
  fields          jsonb NOT NULL,
  person_id       text NULL,
  opportunity_id  text NULL,
  attempts        integer NOT NULL DEFAULT 0,
  last_error      text NULL,
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  created_at      timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX crm_leads_due ON crm_leads (next_attempt_at);
