-- development: the people snapshot version last applied per athlete (athlete-updated
-- `sourceUpdatedAt`). Pub/Sub has no order; an older snapshot arriving late must not overwrite a
-- newer one, above all a photo-consent withdrawal. NULL = no versioned snapshot applied yet.
--
-- RLS: dev_athletes keeps ENABLE + FORCE and its tenant policies; one column.
ALTER TABLE dev_athletes ADD COLUMN source_updated_at timestamptz NULL;
