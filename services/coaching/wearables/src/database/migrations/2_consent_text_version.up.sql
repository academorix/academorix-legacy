-- ACA-934: the Footbar consent wording version the app showed (FOOTBAR_CONSENT_TEXT_VERSION in
-- @academorix/domain). Consents recorded before versions were kept stay NULL.
ALTER TABLE data_consents ADD COLUMN IF NOT EXISTS text_version text NULL;
