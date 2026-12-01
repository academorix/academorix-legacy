-- One requirements register (ACA-2586): the three overlapping registers of academy readiness become
-- one. `requirements` (ACA-2444) is the register; this migration widens it so it can hold everything the
-- other two held, and adds the KYB case as a row of its own.
--
--   * ACA-2165's review items (tenancy `requirement_items`: trade licence, owner / coach identity, the
--     signatory's authority letter, the SMS sender name) move in through `register.ts` `registerAdopt`
--     (the tenancy service reads its legacy rows and hands them over; a database cannot reach another's).
--     Each keeps its history as `requirement_decisions` rows; `legacy_source` / `legacy_id` make the move
--     idempotent and countable (before / after).
--   * The KYB case (`verification_cases`, organization / business_payouts) is mirrored as the kind
--     `business_verification`: its status maps to a requirement state (register-domain.ts
--     `kybRequirementState`) and is kept in step by `syncBusinessRequirement`. The case stays the
--     process (provider sessions, linked people); the register row is what gates and the Requirements
--     centre read.
--   * One CURRENT row per (academy, kind, requester): a partial unique index. Older rows of the same
--     identity (an approved licence and a later request for it, in ACA-2444) stay as history
--     (`is_current` false), so their decisions keep a parent and nothing is counted twice.
--
-- Nothing here edits `requirement_decisions` (append-only): its two new columns are nullable.

SELECT set_config('app.bypass_rls', 'on', false);

ALTER TABLE requirements
  ADD COLUMN file_ids       uuid[]  NOT NULL DEFAULT '{}',  -- fil_… of every document of the latest submission (≤ 5)
  ADD COLUMN number_last4   text    NULL,                   -- identity kinds: the last four characters only
  ADD COLUMN text           text    NULL,                   -- the SMS sender name / the signatory's name
  ADD COLUMN attempt        integer NOT NULL DEFAULT 0,     -- submissions so far
  ADD COLUMN decided_by     uuid    NULL,                   -- the reviewer (operator) of the last decision
  ADD COLUMN file_owner_id  text    NULL,                   -- the id platform/files knows the documents under (default: the row's own id)
  ADD COLUMN is_current     boolean NOT NULL DEFAULT true,
  ADD COLUMN legacy_source  text    NULL,                   -- tenancy_item | kyb: where a migrated row came from
  ADD COLUMN legacy_id      text    NULL;                   -- its id there (idempotent migration, before / after counts)

UPDATE requirements SET file_ids = ARRAY[document_file_id] WHERE document_file_id IS NOT NULL;

UPDATE requirements r SET attempt = s.n
  FROM (SELECT requirement_id, count(*)::int AS n FROM requirement_decisions
         WHERE action = 'submit' GROUP BY requirement_id) s
 WHERE s.requirement_id = r.id;

-- Newest row of an identity is the current one; older rows stay as history.
UPDATE requirements r SET is_current = false
 WHERE EXISTS (SELECT 1 FROM requirements n
                WHERE n.tenant_id = r.tenant_id AND n.kind = r.kind
                  AND n.requester = r.requester AND n.id > r.id);

ALTER TABLE requirements DROP CONSTRAINT requirements_kind_chk;
ALTER TABLE requirements ADD CONSTRAINT requirements_kind_chk CHECK (kind IN (
  'trade_licence','proof_of_address','background_check','sms_sender_letter',
  'owner_identity','coach_identity','signatory_authority','sms_sender_name','business_verification'));
ALTER TABLE requirements ADD CONSTRAINT requirements_files_chk CHECK (cardinality(file_ids) <= 5);
ALTER TABLE requirements ADD CONSTRAINT requirements_last4_chk
  CHECK (number_last4 IS NULL OR number_last4 ~ '^[A-Za-z0-9]{4}$');
ALTER TABLE requirements ADD CONSTRAINT requirements_text_chk CHECK (text IS NULL OR char_length(text) <= 120);
ALTER TABLE requirements ADD CONSTRAINT requirements_attempt_chk CHECK (attempt >= 0);
ALTER TABLE requirements ADD CONSTRAINT requirements_legacy_chk
  CHECK (legacy_source IS NULL OR legacy_source IN ('tenancy_item','kyb'));

CREATE UNIQUE INDEX IF NOT EXISTS requirements_current_uniq
  ON requirements (tenant_id, kind, requester) WHERE is_current;
CREATE UNIQUE INDEX IF NOT EXISTS requirements_legacy_uniq
  ON requirements (legacy_source, legacy_id) WHERE legacy_id IS NOT NULL;

ALTER TABLE requirement_decisions
  ADD COLUMN attempt   integer NULL,                        -- the submission a history entry belongs to
  ADD COLUMN legacy_id text    NULL;                        -- a migrated history entry's id in tenancy `requirement_reviews`
CREATE UNIQUE INDEX IF NOT EXISTS requirement_decisions_legacy_uniq
  ON requirement_decisions (legacy_id) WHERE legacy_id IS NOT NULL;

-- The KYB case of each academy (its newest organization case) as the register row `business_verification`.
INSERT INTO requirements
  (id, tenant_id, root_path, kind, requester, state, case_id, created_by, created_at, updated_at,
   decided_at, legacy_source, legacy_id, is_current)
SELECT gen_random_uuid(), c.tenant_id, c.root_path, 'business_verification', 'academorix',
       CASE c.status
         WHEN 'verified' THEN 'approved'
         WHEN 'rejected' THEN 'rejected'
         WHEN 'expired' THEN 'rejected'
         WHEN 'cancelled' THEN 'rejected'
         WHEN 'submitted' THEN 'submitted'
         WHEN 'needs_review' THEN 'submitted'
         ELSE 'asked'
       END,
       c.id, c.requested_by, c.created_at, c.updated_at, c.verified_at, 'kyb', c.id::text, true
  FROM verification_cases c
 WHERE c.subject_kind = 'organization' AND c.purpose = 'business_payouts'
   AND c.id = (SELECT x.id FROM verification_cases x
                WHERE x.tenant_id = c.tenant_id AND x.subject_kind = 'organization'
                  AND x.purpose = 'business_payouts'
                ORDER BY x.created_at DESC, x.id DESC LIMIT 1)
ON CONFLICT DO NOTHING;

SELECT set_config('app.bypass_rls', '', false);
