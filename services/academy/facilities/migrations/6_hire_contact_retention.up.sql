-- facilities: hirer-contact retention (V7, ACA-749; CTO decision 26 Nov 2026). An outside hirer's name, email and phone
-- (hire quotes, external bookings and external hire series) are an adult's personal data and are cleared 24 months
-- after the hire ends, by a daily job (hire-contact-retention.ts); the booking, the quote and every amount stay.
--
-- New tables only; nothing existing is changed or cleared here. The backlog that is already older than 24 months is
-- cleared by the job itself, and only after its first run has been a dry run that logs the counts (the "backfill after
-- a dry run" of the decision): `hire_contact_retention_runs` records each run, counts only.
--
-- hire_known_tenants: the academies that hold an outside hirer's contact (a tenant id and the first time one was stored:
-- no person, no amount). Global by design, like front-desk's desk_tenants, so the job can visit each academy and then
-- work inside that academy's own tenant transaction (RLS). Written in the same transaction as a quote, an external
-- booking or an external series insert; removed by tenant erasure. Backfilled once below from the rows that exist.
--
-- hire_contact_retention_runs: one row per run of the job: when, dry or not, and how many academies and rows. No tenant
-- id, no person: nothing here is personal data.

CREATE TABLE hire_known_tenants (
  tenant_id     uuid PRIMARY KEY,
  first_seen_at timestamptz NOT NULL
);

CREATE TABLE hire_contact_retention_runs (
  id        bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  ran_at    timestamptz NOT NULL,
  dry_run   boolean NOT NULL,
  tenants   int NOT NULL,                              -- academies visited
  failed    int NOT NULL,                              -- academies skipped after an error (retried next run)
  quotes    int NOT NULL,                              -- quotes due (dry run) or cleared
  bookings  int NOT NULL,                              -- external bookings due or cleared
  series    int NOT NULL,                              -- external hire series due or cleared
  CONSTRAINT hire_contact_retention_runs_counts_check CHECK (
    tenants >= 0 AND failed >= 0 AND quotes >= 0 AND bookings >= 0 AND series >= 0
  )
);
CREATE INDEX hire_contact_retention_runs_dry_idx ON hire_contact_retention_runs (dry_run, ran_at DESC);

SELECT set_config('app.bypass_rls', 'on', false);
INSERT INTO hire_known_tenants (tenant_id, first_seen_at)
  SELECT tenant_id, now() FROM (
    SELECT tenant_id FROM hire_quotes
    UNION SELECT tenant_id FROM facility_bookings WHERE customer_kind = 'external'
    UNION SELECT tenant_id FROM facility_hire_series WHERE customer_kind = 'external'
  ) seen
  ON CONFLICT DO NOTHING;
SELECT set_config('app.bypass_rls', '', false);
