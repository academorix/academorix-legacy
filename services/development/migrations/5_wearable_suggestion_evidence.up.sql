-- development: keep the full evidence behind a wearable (Footbar) card suggestion, so the
-- coach's review queue (`attributeSuggestions`) shows each metric it rests on — sessions,
-- metric, value and the human-readable basis. Aggregates only (no raw streams), NULL for
-- test / gala suggestions. card_suggestions is already tenant-owned (RLS ENABLE + FORCE).
ALTER TABLE card_suggestions ADD COLUMN evidence jsonb NULL;
