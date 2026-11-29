-- First-use family consent (owner decision of 27 Nov 2026, FIG-88): every parent or guardian gives
-- it once before using the apps; it is recorded in this ledger as kind `data_processing`, one row
-- per child, with the version (`text_version`, FAMILY_CONSENT_VERSION in @academorix/domain) and
-- the channel it was given in (mobile | console; seed in the demo world). Null for every other
-- kind and for older rows. The table stays append-only and keeps its RLS (ENABLE + FORCE, tenant
-- policy): adding a column updates no row. Number 15: 13 is on the trains and 14 is taken on an
-- unlanded branch (ACA-2242).
ALTER TABLE consents ADD COLUMN IF NOT EXISTS channel text NULL;
