-- safety: the people snapshot seq last applied per athlete (athlete-updated `sourceSeq`, people's
-- `athletes.facts_seq`), replacing the clock-based `source_updated_at` of migration 5 (never
-- written by a release). An older or equal snapshot is ignored; once a versioned one was applied,
-- unversioned writes (athlete-registered, the sync endpoint, rosters) no longer change the
-- athlete's facts. NULL = none applied yet.
--
-- RLS: athletes keeps ENABLE + FORCE and its tenant policies; one column.
ALTER TABLE athletes DROP COLUMN source_updated_at;
ALTER TABLE athletes ADD COLUMN source_seq bigint NULL;
