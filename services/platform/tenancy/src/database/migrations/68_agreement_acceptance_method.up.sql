-- Legal & Compliance Framework v2.2, technical item T16: versioned acceptance. Beside what migration 49
-- keeps (version, locale, the SHA-256 of the text shown, the member, the academy, the role word and the
-- UTC time), every acceptance now records HOW it was given, the AUTHORITY the member accepted with, and
-- which earlier version a re-acceptance REPLACED (`AcceptanceMethod`, `AcceptanceAuthority` in
-- @academorix/domain requirements.ts; tenancy requirements.ts, signup.ts, agreement-records.ts).
--
--   method              click_through  an owner or admin typed their name and accepted
--                                      (POST /tenancy/agreements/accept)
--                       sign_up        the founder accepted the DPA by founding the academy (signup.ts)
--   authority           console_role      their owner / admin role (the role word is `signer_role`)
--                       signatory_letter  the academy's signatory authority letter was approved then
--   supersedes_version  the version of the same document this acceptance replaced (a re-acceptance
--                       after the version in force changed); null for a first acceptance
--
-- Existing rows: every row before this release was written by POST /tenancy/agreements/accept with the
-- signer's role, so `click_through` / `console_role` are what happened; no document has changed version
-- yet, so `supersedes_version` stays null. The column defaults fill them: adding a column with a constant
-- default rewrites no row and fires no row trigger, so the append-only guard (migration 49) is not
-- touched. That guard compares whole rows, so the new columns can never be changed afterwards either.
--
-- No new table: agreement_acceptances keeps RLS ENABLE + FORCE, its tenant policy and the migration
-- bypass clause (migration 49).
--
-- Down (by hand):
--   DROP INDEX IF EXISTS agreement_acceptances_archive_idx;
--   ALTER TABLE agreement_acceptances DROP CONSTRAINT IF EXISTS agreement_acceptances_supersedes_chk;
--   ALTER TABLE agreement_acceptances DROP CONSTRAINT IF EXISTS agreement_acceptances_authority_chk;
--   ALTER TABLE agreement_acceptances DROP CONSTRAINT IF EXISTS agreement_acceptances_method_chk;
--   ALTER TABLE agreement_acceptances DROP COLUMN IF EXISTS supersedes_version;
--   ALTER TABLE agreement_acceptances DROP COLUMN IF EXISTS authority;
--   ALTER TABLE agreement_acceptances DROP COLUMN IF EXISTS method;

ALTER TABLE agreement_acceptances ADD COLUMN IF NOT EXISTS method text NOT NULL DEFAULT 'click_through';
ALTER TABLE agreement_acceptances ADD COLUMN IF NOT EXISTS authority text NOT NULL DEFAULT 'console_role';
ALTER TABLE agreement_acceptances ADD COLUMN IF NOT EXISTS supersedes_version text NULL;

ALTER TABLE agreement_acceptances DROP CONSTRAINT IF EXISTS agreement_acceptances_method_chk;
ALTER TABLE agreement_acceptances ADD CONSTRAINT agreement_acceptances_method_chk
  CHECK (method IN ('click_through', 'sign_up'));
ALTER TABLE agreement_acceptances DROP CONSTRAINT IF EXISTS agreement_acceptances_authority_chk;
ALTER TABLE agreement_acceptances ADD CONSTRAINT agreement_acceptances_authority_chk
  CHECK (authority IN ('console_role', 'signatory_letter'));
ALTER TABLE agreement_acceptances DROP CONSTRAINT IF EXISTS agreement_acceptances_supersedes_chk;
ALTER TABLE agreement_acceptances ADD CONSTRAINT agreement_acceptances_supersedes_chk
  CHECK (supersedes_version IS NULL
         OR (char_length(supersedes_version) BETWEEN 1 AND 40 AND supersedes_version <> version));

-- The archive and the proof export read one academy's acceptances newest first.
CREATE INDEX IF NOT EXISTS agreement_acceptances_archive_idx
  ON agreement_acceptances (tenant_id, accepted_at DESC, id);
