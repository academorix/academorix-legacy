-- verification manual review (backlog 17.5): reviewer decisions, subject appeals, attempt allowance.
--
-- Tenant-owned (RLS ENABLE + FORCE, policy on app.tenant_id, bypass clause for the reviewer queue):
--   verification_reviews  append-only: one row per reviewer decision or subject appeal

ALTER TABLE verification_cases
  ADD COLUMN attempt_allowance integer NOT NULL DEFAULT 3,  -- +1 per resubmission / provider issue
  ADD COLUMN escalated_at      timestamptz NULL;

-- The reviewer queue reads cases awaiting review across academies, oldest first.
CREATE INDEX IF NOT EXISTS verification_cases_review_idx
  ON verification_cases (id) WHERE status IN ('submitted','needs_review');

CREATE TABLE verification_reviews (
  id              uuid PRIMARY KEY,                 -- vrv_…
  tenant_id       uuid NOT NULL,
  case_id         uuid NOT NULL REFERENCES verification_cases (id),
  actor_user_id   uuid NOT NULL,                    -- the reviewer (operator) or the appealing subject
  actor_kind      text NOT NULL,                    -- reviewer | subject
  action          text NOT NULL,                    -- approve | reject | request_resubmission | escalate | provider_issue | appeal
  reason_code     text NULL,                        -- reviewer reason code (domain.ts REVIEW_REASONS); null for an appeal
  notes           text NULL,                        -- reviewer-only, ≤ 500 chars; never audited, never shown to the subject
  status_before   text NOT NULL,
  status_after    text NOT NULL,
  policy_version  text NOT NULL,
  decided_at      timestamptz NOT NULL,
  CONSTRAINT verification_reviews_kind_chk CHECK (actor_kind IN ('reviewer','subject')),
  CONSTRAINT verification_reviews_action_chk CHECK (action IN (
    'approve','reject','request_resubmission','escalate','provider_issue','appeal')),
  CONSTRAINT verification_reviews_notes_chk CHECK (notes IS NULL OR char_length(notes) <= 500)
);
CREATE INDEX IF NOT EXISTS verification_reviews_case_idx ON verification_reviews (tenant_id, case_id);

ALTER TABLE verification_reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE verification_reviews FORCE ROW LEVEL SECURITY;
CREATE POLICY verification_reviews_tenant_isolation ON verification_reviews
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY verification_reviews_migration_bypass ON verification_reviews
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- A decision is never edited: a correction is a new decision (previous value, actor, time kept).
CREATE OR REPLACE FUNCTION verification_reviews_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'verification_reviews is append-only'; END $$;
CREATE TRIGGER verification_reviews_no_update BEFORE UPDATE OR DELETE ON verification_reviews
  FOR EACH ROW EXECUTE FUNCTION verification_reviews_append_only();
CREATE TRIGGER verification_reviews_no_truncate BEFORE TRUNCATE ON verification_reviews
  FOR EACH STATEMENT EXECUTE FUNCTION verification_reviews_append_only();
