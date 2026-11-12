-- safety: the people snapshot version last applied per athlete (athlete-updated
-- `sourceUpdatedAt`). Pub/Sub has no order; an older snapshot arriving late must not overwrite a
-- newer one. NULL = no versioned snapshot applied yet.
--
-- RLS: athletes keeps ENABLE + FORCE and its tenant policies; one column.
ALTER TABLE athletes ADD COLUMN source_updated_at timestamptz NULL;
