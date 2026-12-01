-- Ops proposals (R1-32c, ACA-1015; board OpsProposal): what Academorix offers one lead academy,
-- written by sales in Ops from the calculator's quote and moved draft -> sent -> accepted /
-- declined, or withdrawn. Global by design (the offer is Academorix's, made to an academy that
-- is not a customer yet) and read by operators only (`operatorFor`, code-enforced, like
-- `platform_incidents`). A row names the academy and the operator who wrote it; the note is
-- checked for personal data before it is stored (no email address, phone number or person's id).
-- Money is integer minor units of `currency`; the totals are worked out from `charges` by the
-- service, never taken from the form.
CREATE TABLE ops_proposals (
  id                  uuid PRIMARY KEY,              -- opr_…
  tenant_id           uuid NOT NULL,                 -- the lead academy (ten_…)
  academy_name        text NOT NULL,                 -- its name when the proposal was written
  plan                text NOT NULL,
  billed_plan         text NOT NULL,                 -- the best-price rule may move it one up
  period              text NOT NULL,
  currency            text NOT NULL,
  athletes            integer NOT NULL,
  academies           integer NOT NULL,
  branches            integer NOT NULL,
  staff_logins        integer NOT NULL,
  add_ons             jsonb NOT NULL DEFAULT '[]',   -- [{ id, units }]
  price_book_version  text NOT NULL,
  charges             jsonb NOT NULL,                -- [{ key, cadence, amountMinor }]
  period_minor        bigint NOT NULL,
  monthly_minor       bigint NOT NULL,
  yearly_minor        bigint NOT NULL,
  once_minor          bigint NOT NULL,
  per_year_minor      bigint NOT NULL,
  valid_until         date NOT NULL,
  note                text NULL,
  status              text NOT NULL,
  created_by          text NOT NULL,                 -- the operator (usr_…)
  created_by_name     text NOT NULL,
  created_at          timestamptz NOT NULL,
  updated_at          timestamptz NOT NULL,
  sent_at             timestamptz NULL,
  closed_at           timestamptz NULL,
  CONSTRAINT ops_proposals_plan_chk
    CHECK (plan IN ('starter', 'pro', 'business', 'enterprise')
       AND billed_plan IN ('starter', 'pro', 'business', 'enterprise')),
  CONSTRAINT ops_proposals_period_chk CHECK (period IN ('month', 'year')),
  CONSTRAINT ops_proposals_currency_chk CHECK (currency IN ('AED', 'SAR', 'USD')),
  CONSTRAINT ops_proposals_counts_chk
    CHECK (athletes >= 0 AND academies >= 1 AND branches >= 1 AND staff_logins >= 1),
  CONSTRAINT ops_proposals_money_chk
    CHECK (period_minor >= 0 AND monthly_minor >= 0 AND yearly_minor >= 0 AND once_minor >= 0
       AND per_year_minor >= 0),
  CONSTRAINT ops_proposals_status_chk
    CHECK (status IN ('draft', 'sent', 'accepted', 'declined', 'withdrawn')),
  CONSTRAINT ops_proposals_closed_chk
    CHECK ((status IN ('accepted', 'declined', 'withdrawn')) = (closed_at IS NOT NULL)),
  CONSTRAINT ops_proposals_note_chk CHECK (note IS NULL OR char_length(note) BETWEEN 1 AND 1000)
);
CREATE INDEX IF NOT EXISTS ops_proposals_list_idx
  ON ops_proposals ((status IN ('draft', 'sent')) DESC, created_at DESC);
CREATE INDEX IF NOT EXISTS ops_proposals_tenant_idx ON ops_proposals (tenant_id, created_at DESC);

-- Every step of a proposal (the first is its writing, as a draft): evidence of what sales offered
-- and what the academy answered, so the database refuses to change or remove a row (the trail's
-- append-only trigger, migration 8).
CREATE TABLE ops_proposal_events (
  id           uuid PRIMARY KEY,                     -- evt_…
  proposal_id  uuid NOT NULL REFERENCES ops_proposals (id),
  status       text NOT NULL,
  note         text NULL,
  by_user      text NOT NULL,                        -- the operator (usr_…)
  by_name      text NOT NULL,
  at           timestamptz NOT NULL,
  CONSTRAINT ops_proposal_events_status_chk
    CHECK (status IN ('draft', 'sent', 'accepted', 'declined', 'withdrawn')),
  CONSTRAINT ops_proposal_events_note_chk
    CHECK (note IS NULL OR char_length(note) BETWEEN 1 AND 1000)
);
CREATE INDEX IF NOT EXISTS ops_proposal_events_proposal_idx
  ON ops_proposal_events (proposal_id, at, id);

CREATE TRIGGER ops_proposal_events_no_update
  BEFORE UPDATE OR DELETE ON ops_proposal_events
  FOR EACH ROW EXECUTE FUNCTION operator_trail_append_only();
CREATE TRIGGER ops_proposal_events_no_truncate
  BEFORE TRUNCATE ON ops_proposal_events
  FOR EACH STATEMENT EXECUTE FUNCTION operator_trail_append_only();
