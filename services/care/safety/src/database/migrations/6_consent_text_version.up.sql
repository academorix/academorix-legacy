-- Which wording a consent decision was given against (docs/policies/ai-consent-texts.md A9, B1 and
-- B11): every new decision of a kind with a versioned text (CONSENT_TEXT_VERSIONS in
-- @academorix/domain: "ai", "video_analysis" and "skills_challenges") records that version, so a
-- guardian's yes can be matched to the words they read. Null = an unversioned kind, or a decision
-- recorded before versions were kept. The table stays append-only: adding a column updates no row.
-- One column for every kind: the notice lane's 60 and the skills lane's 70 were the same column,
-- merged here at the AI phase 4 merge.
ALTER TABLE consents ADD COLUMN IF NOT EXISTS text_version text NULL;
