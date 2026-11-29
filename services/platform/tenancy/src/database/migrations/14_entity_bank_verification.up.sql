-- Backlog 12.6: bank details + verification state on the invoicing entity.
ALTER TABLE business_entities
  ADD COLUMN bank_name           text NULL,
  ADD COLUMN bank_account_name   text NULL,
  ADD COLUMN iban                text NULL,   -- PII: normalised, never returned in full (wire carries iban_masked)
  ADD COLUMN verification_status text NOT NULL DEFAULT 'unverified'; -- unverified | pending | verified | rejected
