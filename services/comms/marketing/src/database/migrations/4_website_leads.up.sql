-- Website form submissions the landing could not email (website-leads.ts). Global by design: a
-- website visitor has no tenant, so no tenant_id and no RLS; written only by the public
-- endpoint, read only by the retry job. A row is deleted once emailed; the job purges anything
-- older than 30 days.
CREATE TABLE website_leads (
  id              uuid PRIMARY KEY,
  kind            text NOT NULL CHECK (kind IN ('demo', 'waitlist', 'dpa', 'beta')),
  ref             text NOT NULL UNIQUE,
  reply_to        text NOT NULL,
  fields          jsonb NOT NULL,
  attempts        integer NOT NULL DEFAULT 0,
  last_error      text NULL,
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  created_at      timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX website_leads_due ON website_leads (next_attempt_at);
