-- Which wording a consent decision was given against (docs/policies/ai-consent-texts.md A9): every
-- new decision of a kind with a versioned text (today only "ai", CONSENT_TEXT_VERSIONS in
-- @academorix/domain) records that version, so a guardian's yes can be matched to the words they
-- read. Null = an unversioned kind, or a decision recorded before versions were kept. The table
-- stays append-only: adding a column updates no row. Numbered 60 so it can be renumbered when this
-- branch lands.
ALTER TABLE consents ADD COLUMN IF NOT EXISTS text_version text NULL;
