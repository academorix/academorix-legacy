-- development: the people snapshot seq last applied per athlete (athlete-updated `sourceSeq`,
-- people's `athletes.facts_seq`). Pub/Sub has no order: an older or equal snapshot is ignored (an
-- equal one that withdraws photo consent still applies the withdrawal), and once a versioned
-- snapshot was applied, unversioned events no longer change the athlete's facts. Separate from
-- `facts_at`, which holds legacy `occurredAt` wall-clock values. NULL = none applied yet.
--
-- RLS: dev_athletes keeps ENABLE + FORCE and its tenant policies; one column.
ALTER TABLE dev_athletes ADD COLUMN source_seq bigint NULL;
