-- Self-service requirements (ACA-2165; tenancy/requirements.ts, requirements-ops.ts).
--
-- What an academy owes Academorix before it goes live, as data:
--
-- 1. agreement_acceptances: an in-app acceptance of the Terms, the DPA, the privacy notice or the
--    founding agreement (the order form): version, locale, the SHA-256 of the document that was
--    shown, who signed (user id + the name they typed + their role) and when. APPEND-ONLY: a second
--    accept of the same version is a replay, never a second row; a newer version is a new row.
--    Kept for the contract's retention period: academy erasure leaves it (the trigger refuses the
--    delete), and a signer's own account erasure replaces only the typed name with `erased`.
--
-- 2. requirement_items: one row per (academy, key) for the items a person at Academorix reviews
--    (trade licence, owner / coach identity, the signatory's authority letter, the SMS sender name).
--    Platform/files ids of the uploaded documents (purpose `requirement_document`), the last four
--    characters of an identity number, a short text (the sender name, the signatory's name) and the
--    decision. Never an image, a full number or a document's contents.
--
-- 3. requirement_reviews: the append-only trail of submissions and decisions (who, what, when, the
--    reviewer's reason, which is shown to the academy and never goes to the audit log).
--
-- 4. tenants.verified_at: when every verification item the academy's kind needs was approved
--    ("Verified academy"); set and cleared in the decision's transaction.
--
-- Tenant-owned tables: RLS ENABLE + FORCE, a tenant policy and the migration bypass clause the
-- reviewer's cross-academy queue uses (as verification_reviews does).

ALTER TABLE tenants ADD COLUMN verified_at timestamptz NULL;

CREATE TABLE agreement_acceptances (
  id              uuid PRIMARY KEY,                 -- agc_…
  tenant_id       uuid NOT NULL,
  kind            text NOT NULL,
  version         text NOT NULL,
  locale          text NOT NULL,
  document_sha256 text NOT NULL,                    -- the hash of the document the signer was shown
  signer_user_id  uuid NOT NULL,
  signer_name     text NOT NULL,                    -- as the signer typed it; `erased` after their account is erased
  signer_role     text NOT NULL,                    -- the signer's console role word (owner, admin …)
  order_form      boolean NOT NULL DEFAULT false,   -- the founding agreement is signed as an order form
  accepted_at     timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT agreement_acceptances_kind_chk CHECK (kind IN ('terms', 'dpa', 'founding_agreement', 'privacy_notice')),
  CONSTRAINT agreement_acceptances_locale_chk CHECK (locale IN ('en', 'ar')),
  CONSTRAINT agreement_acceptances_sha_chk CHECK (document_sha256 ~ '^[0-9a-f]{64}$'),
  CONSTRAINT agreement_acceptances_version_chk CHECK (char_length(version) BETWEEN 1 AND 40),
  CONSTRAINT agreement_acceptances_name_chk CHECK (char_length(signer_name) BETWEEN 2 AND 120),
  CONSTRAINT agreement_acceptances_once UNIQUE (tenant_id, kind, version)
);
CREATE INDEX agreement_acceptances_signer_idx ON agreement_acceptances (signer_user_id);

CREATE TABLE requirement_items (
  id               uuid PRIMARY KEY,                -- rqi_…
  tenant_id        uuid NOT NULL,
  key              text NOT NULL,
  status           text NOT NULL DEFAULT 'todo',
  file_ids         uuid[] NOT NULL DEFAULT '{}',    -- fil_… of `requirement_document` files (platform/files)
  number_last4     text NULL,                       -- identity items: the last four characters only
  text             text NULL,                       -- the SMS sender name / the signatory's name
  submitted_by     uuid NULL,                       -- cleared when that account is erased
  submitted_at     timestamptz NULL,
  decided_by       uuid NULL,                       -- the Academorix reviewer (operator)
  decided_at       timestamptz NULL,
  decision_reason  text NULL,                       -- the reviewer's words, shown to the academy; never audited
  attempt          integer NOT NULL DEFAULT 0,      -- submissions so far
  updated_at       timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT requirement_items_unique UNIQUE (tenant_id, key),
  CONSTRAINT requirement_items_key_chk CHECK (key IN (
    'trade_licence', 'owner_identity', 'coach_identity', 'signatory_authority', 'sms_sender_name')),
  CONSTRAINT requirement_items_status_chk CHECK (status IN (
    'todo', 'in_review', 'changes_requested', 'rejected', 'done')),
  CONSTRAINT requirement_items_last4_chk CHECK (number_last4 IS NULL OR number_last4 ~ '^[A-Za-z0-9]{4}$'),
  CONSTRAINT requirement_items_text_chk CHECK (text IS NULL OR char_length(text) <= 120),
  CONSTRAINT requirement_items_reason_chk CHECK (decision_reason IS NULL OR char_length(decision_reason) <= 500),
  CONSTRAINT requirement_items_files_chk CHECK (cardinality(file_ids) <= 5)
);
-- The reviewer's queue: items waiting for a decision, oldest first.
CREATE INDEX requirement_items_review_idx ON requirement_items (submitted_at, id) WHERE status = 'in_review';
CREATE INDEX requirement_items_submitter_idx ON requirement_items (submitted_by) WHERE submitted_by IS NOT NULL;

CREATE TABLE requirement_reviews (
  id             uuid PRIMARY KEY,                  -- rqw_…
  tenant_id      uuid NOT NULL,
  item_id        uuid NOT NULL REFERENCES requirement_items (id),
  attempt        integer NOT NULL,
  action         text NOT NULL,                     -- submitted | approve | ask_again | reject
  actor_user_id  uuid NOT NULL,                     -- the academy member who submitted, or the reviewer
  reason         text NULL,                         -- the reviewer's words (≤ 500 chars); never in the audit log
  at             timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT requirement_reviews_action_chk CHECK (action IN ('submitted', 'approve', 'ask_again', 'reject')),
  CONSTRAINT requirement_reviews_reason_chk CHECK (reason IS NULL OR char_length(reason) <= 500)
);
CREATE INDEX requirement_reviews_item_idx ON requirement_reviews (tenant_id, item_id, at);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['agreement_acceptances', 'requirement_items', 'requirement_reviews'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format($p$CREATE POLICY %I ON %I
      USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
      WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)$p$, t || '_tenant_isolation', t);
    EXECUTE format($p$CREATE POLICY %I ON %I
      USING (current_setting('app.bypass_rls', true) = 'on')
      WITH CHECK (current_setting('app.bypass_rls', true) = 'on')$p$, t || '_migration_bypass', t);
  END LOOP;
END $$;

-- An acceptance is never edited or removed. Two narrow exceptions, both set by the code that owns them
-- inside its own transaction: a signer's account erasure (`app.account_erasure`) may replace the typed
-- name with `erased` and change nothing else. Academy erasure (`app.erasing`) does NOT pass: the record
-- is kept for the contract's retention period, and the erasure run reports the table as retained.
CREATE OR REPLACE FUNCTION agreement_acceptances_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE'
     AND current_setting('app.account_erasure', true) = 'on'
     AND NEW.signer_name = 'erased'
     AND (to_jsonb(NEW) - 'signer_name') = (to_jsonb(OLD) - 'signer_name') THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'agreement_acceptances is append-only';
END $$;
CREATE TRIGGER agreement_acceptances_no_change BEFORE UPDATE OR DELETE ON agreement_acceptances
  FOR EACH ROW EXECUTE FUNCTION agreement_acceptances_guard();
CREATE TRIGGER agreement_acceptances_no_truncate BEFORE TRUNCATE ON agreement_acceptances
  FOR EACH STATEMENT EXECUTE FUNCTION agreement_acceptances_guard();

-- The trail is never edited; only the academy's own erasure (`app.erasing`) removes it with the item.
CREATE OR REPLACE FUNCTION requirement_reviews_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' AND current_setting('app.erasing', true) = 'on' THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'requirement_reviews is append-only';
END $$;
CREATE TRIGGER requirement_reviews_no_change BEFORE UPDATE OR DELETE ON requirement_reviews
  FOR EACH ROW EXECUTE FUNCTION requirement_reviews_guard();
CREATE TRIGGER requirement_reviews_no_truncate BEFORE TRUNCATE ON requirement_reviews
  FOR EACH STATEMENT EXECUTE FUNCTION requirement_reviews_guard();
