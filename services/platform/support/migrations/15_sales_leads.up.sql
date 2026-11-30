-- Ops sales leads (ACA-2636, board OpsLeads): a school or club the sales team talks to before an
-- academy exists. Global by design (no academy owns a prospect): read and written by operators on
-- the roster with `support` only, code-enforced like the operator roster. The contact (name, role,
-- email, phone) is personal data of someone who is not a member: never copied into the operator
-- trail (ids and stage words only), deleted on request and after 730 days without a change.
-- `stage` holds the manual stages and `invited`; `signed_up` is read from the invite's status.
CREATE TABLE sales_leads (
  id            uuid PRIMARY KEY,                      -- sld_…
  academy_name  text NOT NULL,
  contact_name  text NULL,
  contact_role  text NULL,
  email         text NULL,
  phone         text NULL,
  country       text NULL,                             -- ISO 3166-1 alpha-2
  athletes      integer NULL,
  branches      integer NULL,
  source        text NOT NULL,
  stage         text NOT NULL DEFAULT 'new',
  demo_at       timestamptz NULL,
  plan          text NULL,                             -- the plan talked about (domain plan id)
  invite_id     text NULL,                             -- tenancy's academy invite (public id)
  invited_at    timestamptz NULL,
  created_by    uuid NOT NULL,                         -- the operator (usr_…)
  created_at    timestamptz NOT NULL,
  updated_at    timestamptz NOT NULL,
  stage_at      timestamptz NOT NULL,
  CONSTRAINT sales_leads_stage_chk
    CHECK (stage IN ('new', 'contacted', 'demo_booked', 'invited')),
  CONSTRAINT sales_leads_source_chk
    CHECK (source IN ('website_demo', 'referral', 'event', 'outbound', 'other')),
  CONSTRAINT sales_leads_invited_chk CHECK ((stage = 'invited') = (invite_id IS NOT NULL)),
  CONSTRAINT sales_leads_name_chk CHECK (char_length(academy_name) BETWEEN 1 AND 120),
  CONSTRAINT sales_leads_counts_chk
    CHECK ((athletes IS NULL OR athletes >= 0) AND (branches IS NULL OR branches >= 0))
);
CREATE INDEX IF NOT EXISTS sales_leads_updated_idx ON sales_leads (updated_at);
CREATE INDEX IF NOT EXISTS sales_leads_invite_idx ON sales_leads (invite_id) WHERE invite_id IS NOT NULL;
