-- The approvals engine on the real store (ACA-1539, OV-P6; contract `ApprovalsEngineApi`, spec 9; HIGH,
-- flag `oversightApprovals`, off in production).
--
-- A governed write (a case step, a request's approval, a change to a standard, the publication of a
-- standards pack) is not applied when it is asked for: it is held here as an approval, with the steps of
-- the chain that governs it. The steps are decided one at a time by different officials; when the last
-- one approves, the original action is applied once (`application_state` is set in the same transaction,
-- so a replay or a second approver never applies it twice). A decline, a withdrawal or the end of the
-- waiting time applies nothing.
--
-- An authority has no tenant (ADR 0057): both tables carry `authority_id` under RLS ENABLE + FORCE on
-- `app.authority_id`, set transaction-locally by `withAuthority`. Nothing here is about a child: an
-- approval names an action, a case, a request, a standard or a pack by its reference, the academy by its
-- register reference, and the words the requester and the approvers wrote (screened for a person before
-- they are stored). The payload is the original call's input as the domain handed it over, ids and codes
-- only, never applied until the last step approves.
--
-- Approvals are a record: the policies allow SELECT, INSERT and UPDATE only (a decision is an UPDATE of a
-- step and of its approval), never DELETE. Retention follows the authority's audit log (ADR 0065 open
-- question 2) in a later migration.

CREATE TABLE authority_approvals (
  authority_id        text NOT NULL CHECK (authority_id ~ '^aut_[0-9A-Za-z]{1,96}$'),
  id                  text NOT NULL CHECK (id ~ '^apr_[0-9a-f]{32}$'),
  seq                 bigint NOT NULL CHECK (seq >= 1),
  rule_id             text NOT NULL CHECK (rule_id ~ '^rule_[a-z0-9_]{1,60}$'),
  action_kind         text NOT NULL CHECK (action_kind IN ('issue_case_step', 'close_case', 'approve_request',
                        'change_standard', 'publish_pack')),
  action_step         text NULL CHECK (action_step IN ('notice', 'warning', 'fine_reference', 'measure')),
  governs             text NOT NULL CHECK (governs IN ('notice', 'warning', 'fine', 'measure', 'suspension',
                        'close_case', 'approve_request', 'change_standard', 'publish_pack')),
  subject_kind        text NOT NULL CHECK (subject_kind IN ('case', 'request', 'standard', 'pack')),
  subject_id          text NOT NULL CHECK (subject_id ~ '^[A-Za-z0-9][A-Za-z0-9._:/-]{0,95}$'),
  subject_academy_ref text NULL CHECK (subject_academy_ref ~ '^[A-Za-z0-9][A-Za-z0-9._/-]{0,63}$'),
  method              text NOT NULL CHECK (method IN ('issueCaseStep', 'approveRequest', 'saveStandardChange',
                        'requestPackPublication')),
  payload             jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(payload) = 'object'),
  requested_by        text NOT NULL CHECK (requested_by ~ '^usr_[0-9A-Za-z]{1,96}$'),
  requested_by_role   text NOT NULL CHECK (requested_by_role IN ('chairman', 'head_of_licensing', 'inspector',
                        'safeguarding_lead', 'analyst', 'technical_director', 'call_centre', 'auditor')),
  requested_at        timestamptz NOT NULL,
  expires_at          timestamptz NOT NULL,
  requester_note      text NULL CHECK (char_length(requester_note) <= 500),
  state               text NOT NULL CHECK (state IN ('pending', 'approved', 'declined', 'withdrawn', 'expired')),
  closed_at           timestamptz NULL,
  application_state   text NULL CHECK (application_state IN ('applied', 'not_applied')),
  application_at      timestamptz NULL,
  application_reason  text NULL CHECK (application_reason ~ '^[a-z0-9_]{1,60}$'),
  -- A hash of the official and the Idempotency-Key that withdrew it, so a replay answers the first result.
  withdrawn_key       text NULL CHECK (withdrawn_key ~ '^[0-9a-f]{64}$'),
  revision            integer NOT NULL DEFAULT 1 CHECK (revision >= 1),
  PRIMARY KEY (authority_id, id),
  UNIQUE (authority_id, seq),
  CHECK ((state = 'pending') = (closed_at IS NULL)),
  CHECK ((application_state IS NULL) = (application_at IS NULL)),
  CHECK (application_state IS NULL OR state = 'approved'),
  CHECK (application_reason IS NULL OR application_state = 'not_applied')
);

-- One approval waits on a record at a time (`approval_pending`): the database refuses a second.
CREATE UNIQUE INDEX authority_approvals_one_pending ON authority_approvals (authority_id, subject_kind, subject_id)
  WHERE state = 'pending';
CREATE INDEX authority_approvals_requested ON authority_approvals (authority_id, requested_by, seq DESC);
CREATE INDEX authority_approvals_expiry ON authority_approvals (authority_id, expires_at) WHERE state = 'pending';

CREATE TABLE authority_approval_steps (
  authority_id   text NOT NULL CHECK (authority_id ~ '^aut_[0-9A-Za-z]{1,96}$'),
  approval_id    text NOT NULL,
  idx            integer NOT NULL CHECK (idx >= 0 AND idx < 6),
  approver_role  text NOT NULL CHECK (approver_role IN ('chairman', 'head_of_licensing', 'inspector',
                   'safeguarding_lead', 'analyst', 'technical_director', 'call_centre', 'auditor', 'reviewer',
                   'approver', 'appeals_committee', 'second_approver')),
  state          text NOT NULL CHECK (state IN ('waiting', 'approved', 'declined')),
  decided_by     text NULL CHECK (decided_by ~ '^usr_[0-9A-Za-z]{1,96}$'),
  decided_role   text NULL CHECK (decided_role IN ('chairman', 'head_of_licensing', 'inspector',
                   'safeguarding_lead', 'analyst', 'technical_director', 'call_centre', 'auditor')),
  decided_at     timestamptz NULL,
  reason         text NULL CHECK (char_length(reason) <= 500),
  -- A hash of the official and the Idempotency-Key that decided it, so a replay answers the first result.
  decided_key    text NULL CHECK (decided_key ~ '^[0-9a-f]{64}$'),
  PRIMARY KEY (authority_id, approval_id, idx),
  FOREIGN KEY (authority_id, approval_id) REFERENCES authority_approvals (authority_id, id),
  CHECK ((state = 'waiting') = (decided_by IS NULL AND decided_role IS NULL AND decided_at IS NULL
                                 AND decided_key IS NULL))
);

ALTER TABLE authority_approvals ENABLE ROW LEVEL SECURITY;
ALTER TABLE authority_approvals FORCE ROW LEVEL SECURITY;
CREATE POLICY authority_approvals_read ON authority_approvals FOR SELECT
  USING (authority_id = NULLIF(current_setting('app.authority_id', true), ''));
CREATE POLICY authority_approvals_insert ON authority_approvals FOR INSERT
  WITH CHECK (authority_id = NULLIF(current_setting('app.authority_id', true), ''));
CREATE POLICY authority_approvals_update ON authority_approvals FOR UPDATE
  USING (authority_id = NULLIF(current_setting('app.authority_id', true), ''))
  WITH CHECK (authority_id = NULLIF(current_setting('app.authority_id', true), ''));

ALTER TABLE authority_approval_steps ENABLE ROW LEVEL SECURITY;
ALTER TABLE authority_approval_steps FORCE ROW LEVEL SECURITY;
CREATE POLICY authority_approval_steps_read ON authority_approval_steps FOR SELECT
  USING (authority_id = NULLIF(current_setting('app.authority_id', true), ''));
CREATE POLICY authority_approval_steps_insert ON authority_approval_steps FOR INSERT
  WITH CHECK (authority_id = NULLIF(current_setting('app.authority_id', true), ''));
CREATE POLICY authority_approval_steps_update ON authority_approval_steps FOR UPDATE
  USING (authority_id = NULLIF(current_setting('app.authority_id', true), ''))
  WITH CHECK (authority_id = NULLIF(current_setting('app.authority_id', true), ''));
