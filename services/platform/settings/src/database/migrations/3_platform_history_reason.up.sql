-- Ops auth hardening: a platform-scope write (and an operator-only key) now takes the operator's
-- typed reason (10–500 characters); it is kept with the history row. NULL for user-scope rows
-- and for rows written before this migration. global_history stays global by design (platform
-- and per-user values, code-enforced access) and is now readable by operators for the platform
-- layer (GET /settings/history/:key?scope=platform).
ALTER TABLE global_history ADD COLUMN reason text NULL;
CREATE INDEX IF NOT EXISTS global_history_layer_at_idx ON global_history (layer, at DESC);
