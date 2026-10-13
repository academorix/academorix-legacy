-- audit: the append-only, hash-chained audit log.
-- Tenant isolation: RLS ENABLE + FORCE with a policy on app.tenant_id (template: @academorix/db tenantTableSql).
-- No migration-bypass policy: nothing, not even a backfill, rewrites the audit log.

CREATE EXTENSION IF NOT EXISTS ltree;

CREATE TABLE audit_events (
  id            uuid PRIMARY KEY,                -- UUIDv7; public id aud_…
  tenant_id     uuid NOT NULL,                   -- owning academy (tenancy.tenants.id)
  seq           bigint NOT NULL,                 -- position on the tenant's chain, from 1
  dedupe_key    text NOT NULL,                   -- publisher's key; redelivery seals once
  occurred_at   timestamptz NOT NULL,
  action        text NOT NULL,                   -- @academorix/audit action key
  module        text NOT NULL,
  target_type   text NOT NULL,
  target_id     text NOT NULL,
  athlete_id    text NULL,                       -- the child a record belongs to (History, access log)
  actor_user_id text NULL,                       -- null = system
  scope_path    ltree NOT NULL,                  -- where it happened; scope-filtered reads
  event         jsonb NOT NULL,                  -- the sealed event exactly as hashed
  hash          text NOT NULL,
  prev_hash     text NOT NULL,
  CONSTRAINT audit_events_tenant_seq_key UNIQUE (tenant_id, seq),
  CONSTRAINT audit_events_tenant_dedupe_key UNIQUE (tenant_id, dedupe_key)
);
CREATE INDEX audit_events_target_idx ON audit_events (tenant_id, target_type, target_id);
CREATE INDEX audit_events_athlete_idx ON audit_events (tenant_id, athlete_id) WHERE athlete_id IS NOT NULL;
CREATE INDEX audit_events_occurred_idx ON audit_events (tenant_id, occurred_at DESC);

CREATE INDEX IF NOT EXISTS audit_events_tenant_idx ON audit_events (tenant_id);
CREATE INDEX IF NOT EXISTS audit_events_scope_path_gist ON audit_events USING GIST (scope_path);
ALTER TABLE audit_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_events FORCE ROW LEVEL SECURITY;
CREATE POLICY audit_events_tenant_isolation ON audit_events
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);

CREATE OR REPLACE FUNCTION audit_events_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'audit_events is append-only'; END $$;
CREATE TRIGGER audit_events_no_update BEFORE UPDATE OR DELETE ON audit_events FOR EACH ROW EXECUTE FUNCTION audit_events_append_only();
CREATE TRIGGER audit_events_no_truncate BEFORE TRUNCATE ON audit_events FOR EACH STATEMENT EXECUTE FUNCTION audit_events_append_only();

CREATE TABLE audit_heads (
  tenant_id       uuid PRIMARY KEY,              -- one chain per academy
  seq             bigint NOT NULL,               -- last sealed seq (0 = empty chain)
  hash            text NOT NULL,                 -- last sealed hash (anchor)
  verified_at     timestamptz NULL,
  verified_ok     boolean NULL,
  verified_count  integer NULL,
  broken_seq      bigint NULL,
  broken_event_id text NULL,
  broken_reason   text NULL
);
CREATE INDEX IF NOT EXISTS audit_heads_tenant_idx ON audit_heads (tenant_id);
ALTER TABLE audit_heads ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_heads FORCE ROW LEVEL SECURITY;
CREATE POLICY audit_heads_tenant_isolation ON audit_heads
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
