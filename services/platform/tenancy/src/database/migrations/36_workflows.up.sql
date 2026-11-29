-- Durable workflows (BL 14.15): workflowTablesSql() from @academorix/workflows. Runs back scope-node
-- provisioning (provision-scope-node, workflows.ts), which replaces the reconcile-provisioning
-- sweeper. workflow_queue is global by design (ids, step names and times) and listed in
-- migrations.test.ts.
CREATE TABLE workflow_runs (
  id            text PRIMARY KEY,
  workflow      text NOT NULL,
  tenant_id     uuid,
  parent_run_id text,
  actor         text NOT NULL,
  state         text NOT NULL CHECK (state IN ('running','waiting','compensating','done','failed','reverted','cancelled')),
  input         jsonb NOT NULL,
  result        jsonb,
  error         text,
  created_at    timestamptz NOT NULL,
  updated_at    timestamptz NOT NULL
);
CREATE INDEX workflow_runs_state_idx ON workflow_runs (state, updated_at);

CREATE INDEX IF NOT EXISTS workflow_runs_tenant_idx ON workflow_runs (tenant_id);
ALTER TABLE workflow_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE workflow_runs FORCE ROW LEVEL SECURITY;
CREATE POLICY workflow_runs_tenant_isolation ON workflow_runs
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY workflow_runs_migration_bypass ON workflow_runs
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
CREATE POLICY workflow_runs_system_rows ON workflow_runs
  USING (tenant_id IS NULL AND current_setting('app.system_run', true) = 'on')
  WITH CHECK (tenant_id IS NULL AND current_setting('app.system_run', true) = 'on');

CREATE TABLE workflow_steps (
  run_id           text NOT NULL REFERENCES workflow_runs (id) ON DELETE CASCADE,
  tenant_id        uuid,
  step             text NOT NULL,
  idx              integer NOT NULL,
  state            text NOT NULL CHECK (state IN ('due','waiting','done','skipped','failed','compensated')),
  attempt          integer NOT NULL DEFAULT 0,
  output           jsonb,
  compensate_input jsonb,
  error            text,
  updated_at       timestamptz NOT NULL,
  PRIMARY KEY (run_id, step)
);

CREATE INDEX IF NOT EXISTS workflow_steps_tenant_idx ON workflow_steps (tenant_id);
ALTER TABLE workflow_steps ENABLE ROW LEVEL SECURITY;
ALTER TABLE workflow_steps FORCE ROW LEVEL SECURITY;
CREATE POLICY workflow_steps_tenant_isolation ON workflow_steps
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY workflow_steps_migration_bypass ON workflow_steps
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
CREATE POLICY workflow_steps_system_rows ON workflow_steps
  USING (tenant_id IS NULL AND current_setting('app.system_run', true) = 'on')
  WITH CHECK (tenant_id IS NULL AND current_setting('app.system_run', true) = 'on');

CREATE TABLE workflow_outbox (
  id           text PRIMARY KEY,
  run_id       text NOT NULL REFERENCES workflow_runs (id) ON DELETE CASCADE,
  tenant_id    uuid,
  topic        text NOT NULL,
  payload      jsonb NOT NULL,
  created_at   timestamptz NOT NULL,
  published_at timestamptz
);
CREATE INDEX workflow_outbox_pending_idx ON workflow_outbox (run_id, created_at) WHERE published_at IS NULL;

CREATE INDEX IF NOT EXISTS workflow_outbox_tenant_idx ON workflow_outbox (tenant_id);
ALTER TABLE workflow_outbox ENABLE ROW LEVEL SECURITY;
ALTER TABLE workflow_outbox FORCE ROW LEVEL SECURITY;
CREATE POLICY workflow_outbox_tenant_isolation ON workflow_outbox
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY workflow_outbox_migration_bypass ON workflow_outbox
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
CREATE POLICY workflow_outbox_system_rows ON workflow_outbox
  USING (tenant_id IS NULL AND current_setting('app.system_run', true) = 'on')
  WITH CHECK (tenant_id IS NULL AND current_setting('app.system_run', true) = 'on');

-- Global by design: scheduling pointers only (ids and times), claimed across tenants.
CREATE TABLE workflow_queue (
  run_id      text NOT NULL,
  step        text NOT NULL,
  kind        text NOT NULL CHECK (kind IN ('invoke','wait','compensate','outbox')),
  tenant_id   uuid,
  due_at      timestamptz NOT NULL,
  lease_until timestamptz,
  claims      integer NOT NULL DEFAULT 0,
  PRIMARY KEY (run_id, step, kind)
);
CREATE INDEX workflow_queue_due_idx ON workflow_queue (due_at);

-- Nodes the old sweeper had not reached yet (a crash between create and activate) get the run
-- the engine would have started: run, first step due, its queue row. The tick finishes them.
CREATE FUNCTION pg_temp.scope_public_id(u uuid) RETURNS text LANGUAGE plpgsql AS $$
DECLARE
  h text := replace(u::text, '-', '');
  n numeric := 0;
  out text := '';
BEGIN
  FOR i IN 1..32 LOOP
    n := n * 16 + ('x' || substr(h, i, 1))::bit(4)::int;
  END LOOP;
  FOR i IN 1..26 LOOP
    out := substr('0123456789abcdefghjkmnpqrstvwxyz', mod(n, 32)::int + 1, 1) || out;
    n := div(n, 32);
  END LOOP;
  RETURN 'scp_' || out;
END $$;

SELECT set_config('app.bypass_rls', 'on', false);

INSERT INTO workflow_runs (id, workflow, tenant_id, parent_run_id, actor, state, input, created_at, updated_at)
SELECT 'scope-provision:' || pg_temp.scope_public_id(s.id), 'provision-scope-node', s.tenant_id, NULL,
       'system', 'running', jsonb_build_object('scopeId', pg_temp.scope_public_id(s.id)), now(), now()
  FROM scopes s
 WHERE s.status = 'provisioning'
ON CONFLICT (id) DO NOTHING;

INSERT INTO workflow_steps (run_id, tenant_id, step, idx, state, attempt, updated_at)
SELECT r.id, r.tenant_id, 'announce-created', 0, 'due', 0, now()
  FROM workflow_runs r
 WHERE r.workflow = 'provision-scope-node'
ON CONFLICT (run_id, step) DO NOTHING;

INSERT INTO workflow_queue (run_id, step, kind, tenant_id, due_at, lease_until, claims)
SELECT r.id, 'announce-created', 'invoke', r.tenant_id, now(), NULL, 0
  FROM workflow_runs r
 WHERE r.workflow = 'provision-scope-node'
ON CONFLICT (run_id, step, kind) DO NOTHING;

SELECT set_config('app.bypass_rls', '', false);
