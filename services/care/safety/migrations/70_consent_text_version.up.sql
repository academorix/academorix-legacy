-- Which wording a consent decision was given against (docs/policies/ai-consent-texts.md B1 and
-- B10): every new decision of a kind with a versioned text (CONSENT_TEXT_VERSIONS in
-- @academorix/domain: `video_analysis` and `skills_challenges` here) records that version, so a
-- guardian's yes can be matched to the words they read. Null = an unversioned kind, or a decision
-- recorded before versions were kept. The table stays append-only: adding a column updates no row.
-- IF NOT EXISTS: another lane adds the same column for the "ai" kind; whichever lands second is a
-- no-op. Numbered 70 so it can be renumbered when this branch lands.
ALTER TABLE consents ADD COLUMN IF NOT EXISTS text_version text NULL;
