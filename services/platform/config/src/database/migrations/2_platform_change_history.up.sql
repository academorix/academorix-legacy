-- Ops auth hardening: the release policy and the platform status were overwritten in place
-- (release_policies / platform_status keep only the last writer). Every change now appends one
-- row here, in the same transaction as the write: what it was, what it became, who, why, when.
--
-- Global by design and append-only, like override_history: platform-operator data, never served
-- to an academy, read only through the operator's Change history. No data is inserted here.
CREATE TABLE platform_change_history (
  id               uuid PRIMARY KEY,                 -- UUIDv7
  kind             text NOT NULL CHECK (kind IN ('release_policy', 'platform_status')),
  subject          text NOT NULL,                    -- the platform (ios | android | web), or '' for the status
  before           jsonb NULL,                       -- null = nothing stored before (the built-in default)
  after            jsonb NOT NULL,
  reason           text NOT NULL,                    -- the operator's typed reason (10–500 characters)
  actor            uuid NOT NULL,                    -- operator user
  idempotency_key  text NULL,
  at               timestamptz NOT NULL
);
CREATE INDEX platform_change_history_kind_idx ON platform_change_history (kind, subject, at DESC);
CREATE INDEX platform_change_history_actor_idx ON platform_change_history (actor, at DESC);
CREATE INDEX override_history_actor_idx ON override_history (actor, at DESC);
CREATE INDEX override_history_subject_idx ON override_history (subject, at DESC) WHERE subject IS NOT NULL;

CREATE OR REPLACE FUNCTION platform_change_history_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'platform_change_history is append-only'; END $$;
CREATE TRIGGER platform_change_history_no_update BEFORE UPDATE OR DELETE ON platform_change_history
  FOR EACH ROW EXECUTE FUNCTION platform_change_history_append_only();
CREATE TRIGGER platform_change_history_no_truncate BEFORE TRUNCATE ON platform_change_history
  FOR EACH STATEMENT EXECUTE FUNCTION platform_change_history_append_only();
