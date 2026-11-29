import { tenantTableSql } from "@academorix/db";

/*
 * The migration template a service pastes into its next `<n>_workflows.up.sql` (Encore applies
 * plain SQL). Run / step / outbox rows are tenant-owned (RLS ENABLE + FORCE) and also admit
 * system rows (`tenant_id NULL`, BL 14.19) through the system-rows policy only. `workflow_queue`
 * is global by design — run ids, step names and times, no tenant data — so a single claim can
 * span tenants; list it as such in the service's migrations.test.ts.
 */
export function workflowTablesSql(): string {
  return [
    `CREATE TABLE workflow_runs (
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
CREATE INDEX workflow_runs_state_idx ON workflow_runs (state, updated_at);`,
    tenantTableSql({ table: "workflow_runs", systemRows: true }),
    `CREATE TABLE workflow_steps (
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
);`,
    tenantTableSql({ table: "workflow_steps", systemRows: true }),
    `CREATE TABLE workflow_outbox (
  id           text PRIMARY KEY,
  run_id       text NOT NULL REFERENCES workflow_runs (id) ON DELETE CASCADE,
  tenant_id    uuid,
  topic        text NOT NULL,
  payload      jsonb NOT NULL,
  created_at   timestamptz NOT NULL,
  published_at timestamptz
);
CREATE INDEX workflow_outbox_pending_idx ON workflow_outbox (run_id, created_at) WHERE published_at IS NULL;`,
    tenantTableSql({ table: "workflow_outbox", systemRows: true }),
    `-- Global by design: scheduling pointers only (ids and times), claimed across tenants.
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
CREATE INDEX workflow_queue_due_idx ON workflow_queue (due_at);`,
  ].join("\n\n");
}

/** Tables `workflowTablesSql()` creates without RLS (for a service's migrations.test.ts allow-list). */
export const WORKFLOW_GLOBAL_TABLES = ["workflow_queue"] as const;
