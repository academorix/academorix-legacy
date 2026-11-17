-- audit: who acted (platform foundations F24, docs/plans/actor-kind-f24-2026-11-16.md).
-- A nullable kind column beside actor_user_id. NULL = a line sealed before the column existed, or
-- one whose publisher sent no kind: both read as 'user'. There is no backfill: the log is append-only
-- (migration 1 trigger) and the sealed event, which is what the chain hashes, is never rewritten.
-- The agent's tool name stays inside the sealed event (event->'actor'->>'tool'); it is not a column.
-- RLS is unchanged: audit_events stays ENABLE + FORCE with its tenant policy and no bypass policy.

ALTER TABLE audit_events ADD COLUMN actor_kind text NULL;
ALTER TABLE audit_events ADD CONSTRAINT audit_events_actor_kind_check
  CHECK (actor_kind IS NULL OR actor_kind IN ('user', 'agent', 'service', 'system', 'job'));
