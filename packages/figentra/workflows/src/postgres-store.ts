import {
  decodePublicId,
  defineTenantContext,
  encodePublicId,
  InvalidIdError,
  withGlobal,
  withSystem,
} from "@academorix/db";
import type { EntityManager, MikroORM } from "@mikro-orm/postgresql";

import type {
  OutboxRow,
  QueueKind,
  QueueRow,
  RunRow,
  StepRow,
  StoreTx,
  WorkflowStore,
} from "./store";

/*
 * The Postgres store over the service's own database (tables from `workflowTablesSql()`).
 * Run / step / outbox rows are tenant-owned (RLS ENABLE + FORCE, system rows via withSystem);
 * `workflow_queue` holds ids and times only and is global, so one claim spans tenants.
 * Times come from the engine's clock, never SQL now(), so tests can jump timers.
 */

type Row = Record<string, unknown>;
// Lists go in as one JSON parameter: knex expands a bound array into several placeholders.

export interface PostgresStoreOptions {
  /** The product's tenant id prefix (`ten` in `ten_…`); a tenant id of another kind is rejected. */
  tenantPrefix: string;
}

export function postgresStore(
  orm: MikroORM,
  { tenantPrefix }: PostgresStoreOptions,
): WorkflowStore {
  const { withTenant } = defineTenantContext(tenantPrefix);
  const tenantIn = (id: string | null) => {
    if (id === null) return null;
    const uuid = decodePublicId(tenantPrefix, id);
    if (!uuid) throw new InvalidIdError("tenant", id, tenantPrefix);
    return uuid;
  };
  const tenantOut = (uuid: unknown) =>
    uuid == null ? null : encodePublicId(tenantPrefix, String(uuid));
  const date = (v: unknown) => (v instanceof Date ? v : new Date(String(v)));
  const json = (v: unknown) => JSON.stringify(v ?? null);

  function runOf(r: Row): RunRow {
    return {
      id: String(r.id),
      workflow: String(r.workflow),
      tenantId: tenantOut(r.tenant_id),
      parentRunId: (r.parent_run_id as string | null) ?? null,
      actor: String(r.actor),
      state: r.state as RunRow["state"],
      input: r.input,
      result: r.result ?? null,
      error: (r.error as string | null) ?? null,
      createdAt: date(r.created_at),
      updatedAt: date(r.updated_at),
    };
  }

  function stepOf(r: Row): StepRow {
    return {
      runId: String(r.run_id),
      tenantId: tenantOut(r.tenant_id),
      step: String(r.step),
      idx: Number(r.idx),
      state: r.state as StepRow["state"],
      attempt: Number(r.attempt),
      output: r.output ?? null,
      compensateInput: r.compensate_input ?? null,
      error: (r.error as string | null) ?? null,
      updatedAt: date(r.updated_at),
    };
  }

  function queueOf(r: Row): QueueRow {
    return {
      runId: String(r.run_id),
      step: String(r.step),
      kind: r.kind as QueueKind,
      tenantId: tenantOut(r.tenant_id),
      dueAt: date(r.due_at),
      leaseUntil: r.lease_until == null ? null : date(r.lease_until),
      claims: Number(r.claims),
    };
  }

  function outboxOf(r: Row): OutboxRow {
    return {
      id: String(r.id),
      runId: String(r.run_id),
      tenantId: tenantOut(r.tenant_id),
      topic: String(r.topic),
      payload: r.payload,
      createdAt: date(r.created_at),
      publishedAt: r.published_at == null ? null : date(r.published_at),
    };
  }

  function pgTx(em: EntityManager): StoreTx {
    const q = (sql: string, params: unknown[] = []) => em.execute<Row[]>(sql, params);
    return {
      em,
      async insertRun(r) {
        const rows = await q(
          `INSERT INTO workflow_runs (id, workflow, tenant_id, parent_run_id, actor, state, input, result, error, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?::jsonb, ?::jsonb, ?, ?, ?) ON CONFLICT (id) DO NOTHING RETURNING id`,
          [
            r.id,
            r.workflow,
            tenantIn(r.tenantId),
            r.parentRunId,
            r.actor,
            r.state,
            json(r.input),
            json(r.result),
            r.error,
            r.createdAt,
            r.updatedAt,
          ],
        );
        return rows.length > 0;
      },
      async getRun(id) {
        const [r] = await q(`SELECT * FROM workflow_runs WHERE id = ?`, [id]);
        return r ? runOf(r) : null;
      },
      async updateRun(id, p) {
        await q(
          `UPDATE workflow_runs SET
             state = COALESCE(?, state),
             result = CASE WHEN ? THEN ?::jsonb ELSE result END,
             error = CASE WHEN ? THEN ? ELSE error END,
             updated_at = COALESCE(?, updated_at)
           WHERE id = ?`,
          [
            p.state ?? null,
            "result" in p,
            json(p.result),
            "error" in p,
            p.error ?? null,
            p.updatedAt ?? null,
            id,
          ],
        );
      },
      async getSteps(runId) {
        return (await q(`SELECT * FROM workflow_steps WHERE run_id = ? ORDER BY idx`, [runId])).map(
          stepOf,
        );
      },
      async upsertStep(s) {
        await q(
          `INSERT INTO workflow_steps (run_id, tenant_id, step, idx, state, attempt, output, compensate_input, error, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?::jsonb, ?::jsonb, ?, ?)
           ON CONFLICT (run_id, step) DO UPDATE SET state = EXCLUDED.state, attempt = EXCLUDED.attempt,
             output = EXCLUDED.output, compensate_input = EXCLUDED.compensate_input,
             error = EXCLUDED.error, updated_at = EXCLUDED.updated_at`,
          [
            s.runId,
            tenantIn(s.tenantId),
            s.step,
            s.idx,
            s.state,
            s.attempt,
            json(s.output),
            json(s.compensateInput),
            s.error,
            s.updatedAt,
          ],
        );
      },
      async patchStep(runId, step, p) {
        await q(
          `UPDATE workflow_steps SET state = COALESCE(?, state), attempt = COALESCE(?, attempt),
             error = CASE WHEN ? THEN ? ELSE error END, updated_at = COALESCE(?, updated_at)
           WHERE run_id = ? AND step = ?`,
          [
            p.state ?? null,
            p.attempt ?? null,
            "error" in p,
            p.error ?? null,
            p.updatedAt ?? null,
            runId,
            step,
          ],
        );
      },
      async lockQueue(k) {
        const rows = await q(
          `SELECT 1 FROM workflow_queue WHERE run_id = ? AND step = ? AND kind = ? AND claims = ? FOR UPDATE`,
          [k.runId, k.step, k.kind, k.claims],
        );
        return rows.length > 0;
      },
      async putQueue(r) {
        await q(
          `INSERT INTO workflow_queue (run_id, step, kind, tenant_id, due_at, lease_until, claims)
           VALUES (?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT (run_id, step, kind) DO UPDATE SET due_at = EXCLUDED.due_at,
             lease_until = EXCLUDED.lease_until, claims = EXCLUDED.claims`,
          [r.runId, r.step, r.kind, tenantIn(r.tenantId), r.dueAt, r.leaseUntil, r.claims],
        );
      },
      async deleteQueue(k) {
        await q(`DELETE FROM workflow_queue WHERE run_id = ? AND step = ? AND kind = ?`, [
          k.runId,
          k.step,
          k.kind,
        ]);
      },
      async deleteRunQueue(runId, kinds) {
        await q(
          `DELETE FROM workflow_queue WHERE run_id = ? AND kind IN (SELECT jsonb_array_elements_text(?::jsonb))`,
          [runId, JSON.stringify(kinds)],
        );
      },
      async insertOutbox(r) {
        await q(
          `INSERT INTO workflow_outbox (id, run_id, tenant_id, topic, payload, created_at) VALUES (?, ?, ?, ?, ?::jsonb, ?)`,
          [r.id, r.runId, tenantIn(r.tenantId), r.topic, json(r.payload), r.createdAt],
        );
      },
      async takeOutbox(runId, limit) {
        const rows = await q(
          `SELECT * FROM workflow_outbox WHERE run_id = ? AND published_at IS NULL
           ORDER BY created_at, id LIMIT ? FOR UPDATE SKIP LOCKED`,
          [runId, limit],
        );
        return rows.map(outboxOf);
      },
      async markPublished(ids, at) {
        await q(
          `UPDATE workflow_outbox SET published_at = ? WHERE id IN (SELECT jsonb_array_elements_text(?::jsonb))`,
          [at, JSON.stringify(ids)],
        );
      },
      async listRuns(f) {
        const states = f.states ? JSON.stringify(f.states) : null;
        const rows = await q(
          `SELECT * FROM workflow_runs
           WHERE (?::jsonb IS NULL OR state IN (SELECT jsonb_array_elements_text(?::jsonb)))
             AND (?::text IS NULL OR workflow = ?)
             AND (?::timestamptz IS NULL OR updated_at < ?)
           ORDER BY updated_at DESC LIMIT ?`,
          [
            states,
            states,
            f.workflow ?? null,
            f.workflow ?? null,
            f.updatedBefore ?? null,
            f.updatedBefore ?? null,
            f.limit,
          ],
        );
        return rows.map(runOf);
      },
    };
  }

  return {
    inTenant(tenantId, fn) {
      return tenantId === null
        ? withSystem(orm, (em) => fn(pgTx(em)))
        : withTenant(orm, { tenantID: tenantId }, (em) => fn(pgTx(em)));
    },
    claim(now, leaseMs, limit) {
      return withGlobal(orm, async (em) => {
        const rows = await em.execute<Row[]>(
          `UPDATE workflow_queue q SET claims = q.claims + 1, lease_until = ?
           FROM (SELECT run_id, step, kind FROM workflow_queue
                 WHERE due_at <= ? AND (lease_until IS NULL OR lease_until <= ?)
                 ORDER BY due_at LIMIT ? FOR UPDATE SKIP LOCKED) c
           WHERE q.run_id = c.run_id AND q.step = c.step AND q.kind = c.kind
           RETURNING q.*`,
          [new Date(now.getTime() + leaseMs), now, now, limit],
        );
        return rows.map(queueOf);
      });
    },
    findWait(runId, step) {
      return withGlobal(orm, async (em) => {
        const [r] = await em.execute<Row[]>(
          `SELECT * FROM workflow_queue WHERE run_id = ? AND step = ? AND kind = 'wait'`,
          [runId, step],
        );
        return r ? queueOf(r) : null;
      });
    },
  };
}
