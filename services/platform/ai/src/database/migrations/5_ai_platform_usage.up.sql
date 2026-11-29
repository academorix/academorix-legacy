-- Platform AI metering (phase 4): model calls made for no academy — the operator's assist
-- (ticket triage, academy health) and the public website's help chat. Counts only: never a
-- prompt, an output, a user, an IP or a tenant. One table per region (each region's own
-- database), like every other table; access in code (ai.platformUsage, operators only).
CREATE TABLE ai_platform_usage (
  id             uuid PRIMARY KEY,
  bucket         text NOT NULL,            -- operator | public
  capability     text NOT NULL,            -- operator.ticket-triage | operator.academy-health | public.help
  provider       text NOT NULL,
  model          text NOT NULL,
  input_tokens   integer NOT NULL,
  output_tokens  integer NOT NULL,
  cost_micros    bigint NOT NULL,
  outcome        text NOT NULL,            -- ok | error
  created_at     timestamptz NOT NULL,
  CONSTRAINT ai_platform_usage_bucket_chk CHECK (bucket IN ('operator', 'public')),
  CONSTRAINT ai_platform_usage_outcome_chk CHECK (outcome IN ('ok', 'error'))
);
CREATE INDEX ai_platform_usage_created_idx ON ai_platform_usage (bucket, created_at);
