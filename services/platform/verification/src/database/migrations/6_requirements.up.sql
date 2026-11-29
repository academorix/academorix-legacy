-- The academy requirement register (ACA-2444, board OpsRequirements): the documents an academy sends
-- for a provider (Stripe), the law (the telecom regulator), its safety duty or Academorix itself,
-- and the Ops reviewers' decisions on them.
--
-- Tenant-owned (RLS ENABLE + FORCE, policy on app.tenant_id, bypass clause for the reviewer queue):
--   requirements           one row per requirement; the document is a file id in platform/files
--                          (private bucket, purpose requirement_document), never bytes or a URL
--   requirement_decisions  append-only: who sent, asked again, approved, rejected or escalated, when

CREATE TABLE requirements (
  id                uuid PRIMARY KEY,                 -- vrq_…
  tenant_id         uuid NOT NULL,
  root_path         text NOT NULL,                    -- the academy root (audit scope)
  kind              text NOT NULL,
  requester         text NOT NULL,
  state             text NOT NULL,
  document_file_id  uuid NULL,                        -- fil_… (platform/files), the latest document sent
  reference         text NULL,                        -- e.g. a licence number: shown masked (last 4); full only on an audited reveal
  sent_by           uuid NULL,                        -- the member who sent the latest document
  sent_at           timestamptz NULL,
  case_id           uuid NULL,                        -- vcs_… a verification case it belongs to, when there is one
  academy_reason    text NULL,                        -- the reason the academy sees (reject / send again); never the operator's note
  created_by        uuid NOT NULL,
  created_at        timestamptz NOT NULL,
  updated_at        timestamptz NOT NULL,
  decided_at        timestamptz NULL,
  escalated_at      timestamptz NULL,
  CONSTRAINT requirements_kind_chk CHECK (kind IN (
    'trade_licence','proof_of_address','background_check','sms_sender_letter')),
  CONSTRAINT requirements_requester_chk CHECK (requester IN (
    'stripe','telecom_regulator','safety','academorix')),
  CONSTRAINT requirements_state_chk CHECK (state IN (
    'submitted','reupload_requested','approved','rejected','escalated')),
  CONSTRAINT requirements_reference_chk CHECK (reference IS NULL OR char_length(reference) <= 64),
  CONSTRAINT requirements_reason_chk CHECK (academy_reason IS NULL OR char_length(academy_reason) <= 500)
);
CREATE INDEX IF NOT EXISTS requirements_tenant_idx ON requirements (tenant_id, kind, requester);
-- The reviewer queue reads requirements awaiting a person across academies, oldest first.
CREATE INDEX IF NOT EXISTS requirements_review_idx
  ON requirements (id) WHERE state IN ('submitted','escalated');

ALTER TABLE requirements ENABLE ROW LEVEL SECURITY;
ALTER TABLE requirements FORCE ROW LEVEL SECURITY;
CREATE POLICY requirements_tenant_isolation ON requirements
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY requirements_migration_bypass ON requirements
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

CREATE TABLE requirement_decisions (
  id               uuid PRIMARY KEY,                  -- vrd_…
  tenant_id        uuid NOT NULL,
  requirement_id   uuid NOT NULL REFERENCES requirements (id),
  actor_user_id    uuid NOT NULL,                     -- the reviewer (operator) or the member who sent
  actor_kind       text NOT NULL,                     -- reviewer | academy
  action           text NOT NULL,                     -- submit | approve | request_reupload | reject | escalate
  file_id          uuid NULL,                         -- the document this entry is about
  academy_reason   text NULL,                         -- shown to the academy (reject / send again)
  operator_reason  text NULL,                         -- the reviewer's typed reason: reviewers only, never the academy
  state_before     text NULL,                         -- null on the first submission
  state_after      text NOT NULL,
  decided_at       timestamptz NOT NULL,
  CONSTRAINT requirement_decisions_kind_chk CHECK (actor_kind IN ('reviewer','academy')),
  CONSTRAINT requirement_decisions_action_chk CHECK (action IN (
    'submit','approve','request_reupload','reject','escalate')),
  CONSTRAINT requirement_decisions_academy_reason_chk
    CHECK (academy_reason IS NULL OR char_length(academy_reason) <= 500),
  CONSTRAINT requirement_decisions_operator_reason_chk
    CHECK (operator_reason IS NULL OR char_length(operator_reason) <= 2000)
);
CREATE INDEX IF NOT EXISTS requirement_decisions_requirement_idx
  ON requirement_decisions (tenant_id, requirement_id);
-- The "Decided" view reads reviewer decisions across academies, newest first.
CREATE INDEX IF NOT EXISTS requirement_decisions_decided_idx
  ON requirement_decisions (id DESC) WHERE action IN ('approve','request_reupload','reject');

ALTER TABLE requirement_decisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE requirement_decisions FORCE ROW LEVEL SECURITY;
CREATE POLICY requirement_decisions_tenant_isolation ON requirement_decisions
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY requirement_decisions_migration_bypass ON requirement_decisions
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- A decision is never edited: a correction is a new decision. Tenant erasure may hard-delete the
-- erased academy's rows (4_erasure.up.sql shape: DELETE only, transaction-local app.erasing).
CREATE OR REPLACE FUNCTION requirement_decisions_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE'
     AND current_setting('app.erasing', true) = 'on'
     AND OLD.tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'requirement_decisions is append-only';
END $$;
CREATE TRIGGER requirement_decisions_no_update BEFORE UPDATE OR DELETE ON requirement_decisions
  FOR EACH ROW EXECUTE FUNCTION requirement_decisions_append_only();
CREATE TRIGGER requirement_decisions_no_truncate BEFORE TRUNCATE ON requirement_decisions
  FOR EACH STATEMENT EXECUTE FUNCTION requirement_decisions_append_only();
