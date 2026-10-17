-- development: tenant-editable norm tables. An academy may replace the coded reference norms
-- (P10–P90 per test, gender and age) with its own rows; `norm_tables` holds them by test key
-- ({ "<testKey>": NormRow[] }), NULL = the coded norms everywhere. No PII (numbers only).
-- dev_settings is already tenant-owned (RLS ENABLE + FORCE, 2_goals).
ALTER TABLE dev_settings ADD COLUMN norm_tables jsonb NULL;
