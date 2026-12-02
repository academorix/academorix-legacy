import type { EntityManager } from "@mikro-orm/postgresql";

import type {
  OutboxRow,
  QueueKey,
  QueueRow,
  RunRow,
  StepRow,
  StoreTx,
  WorkflowStore,
} from "./store.store";

interface State {
  runs: Map<string, RunRow>;
  steps: Map<string, StepRow>;
  queue: Map<string, QueueRow>;
  outbox: Map<string, OutboxRow>;
}

const qk = (k: QueueKey) => `${k.runId}|${k.step}|${k.kind}`;
const sk = (runId: string, step: string) => `${runId}|${step}`;

/**
 * In-memory store for unit tests: a transaction is a snapshot restored on throw, and run / step /
 * outbox rows are filtered by tenant like RLS (system rows only in a null-tenant transaction).
 * Steps get no EntityManager here — a step that touches `ctx.tx` needs `encore test` + Postgres.
 */
export function memoryStore() {
  let s: State = { runs: new Map(), steps: new Map(), queue: new Map(), outbox: new Map() };

  function tx(tenantId: string | null): StoreTx {
    const mine = <T extends { tenantId: string | null }>(r: T | undefined) =>
      r && r.tenantId === tenantId ? r : undefined;
    const check = (rowTenant: string | null) => {
      if (rowTenant !== tenantId) throw new Error("new row violates row-level security policy");
    };
    return {
      em: undefined as unknown as EntityManager,
      async insertRun(run) {
        check(run.tenantId);
        if (s.runs.has(run.id)) return false;
        s.runs.set(run.id, { ...run });
        return true;
      },
      async getRun(id) {
        const r = mine(s.runs.get(id));
        return r ? { ...r } : null;
      },
      async lockRun(id) {
        const r = mine(s.runs.get(id));
        return r ? { ...r } : null;
      },
      async updateRun(id, patch) {
        const r = mine(s.runs.get(id));
        if (r) Object.assign(r, patch);
      },
      async getSteps(runId) {
        return [...s.steps.values()]
          .filter((r) => r.runId === runId && r.tenantId === tenantId)
          .sort((a, b) => a.idx - b.idx)
          .map((r) => ({ ...r }));
      },
      async upsertStep(row) {
        check(row.tenantId);
        s.steps.set(sk(row.runId, row.step), { ...row });
      },
      async patchStep(runId, step, patch) {
        const r = mine(s.steps.get(sk(runId, step)));
        if (r) Object.assign(r, patch);
      },
      async lockQueue(q) {
        return s.queue.get(qk(q))?.claims === q.claims;
      },
      async putQueue(row) {
        s.queue.set(qk(row), { ...row });
      },
      async deleteQueue(key) {
        s.queue.delete(qk(key));
      },
      async deleteRunQueue(runId, kinds) {
        for (const [k, r] of s.queue)
          if (r.runId === runId && kinds.includes(r.kind)) s.queue.delete(k);
      },
      async insertOutbox(row) {
        check(row.tenantId);
        s.outbox.set(row.id, { ...row });
      },
      async takeOutbox(runId, limit) {
        return [...s.outbox.values()]
          .filter((r) => r.runId === runId && r.tenantId === tenantId && !r.publishedAt)
          .sort((a, b) => (a.id < b.id ? -1 : 1))
          .slice(0, limit)
          .map((r) => ({ ...r }));
      },
      async markPublished(ids, at) {
        for (const id of ids) {
          const r = mine(s.outbox.get(id));
          if (r) r.publishedAt = at;
        }
      },
      async listRuns(f) {
        return [...s.runs.values()]
          .filter(
            (r) =>
              r.tenantId === tenantId &&
              (!f.states || f.states.includes(r.state)) &&
              (!f.workflow || r.workflow === f.workflow) &&
              (!f.updatedBefore || r.updatedAt < f.updatedBefore),
          )
          .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime())
          .slice(0, f.limit)
          .map((r) => ({ ...r }));
      },
    };
  }

  const store: WorkflowStore = {
    async inTenant(tenantId, fn) {
      const snapshot = structuredClone(s);
      try {
        return await fn(tx(tenantId));
      } catch (e) {
        s = snapshot;
        throw e;
      }
    },
    inEm(_em, tenantId) {
      return tx(tenantId);
    },
    async claim(now, leaseMs, limit, runId) {
      const due = [...s.queue.values()]
        .filter((q) => runId === undefined || q.runId === runId)
        .filter((q) => q.dueAt <= now && (!q.leaseUntil || q.leaseUntil <= now))
        .sort((a, b) => a.dueAt.getTime() - b.dueAt.getTime())
        .slice(0, limit);
      for (const q of due) {
        q.claims += 1;
        q.leaseUntil = new Date(now.getTime() + leaseMs);
      }
      return due.map((q) => ({ ...q }));
    },
    async findWait(runId, step) {
      const q = s.queue.get(qk({ runId, step, kind: "wait" }));
      return q ? { ...q } : null;
    },
  };

  return {
    store,
    /** Raw state for assertions (not tenant-filtered). */
    get state(): Readonly<State> {
      return s;
    },
    /** The earliest due time of claimable work, ignoring open-ended waits. */
    nextDue(): Date | null {
      const times = [...s.queue.values()]
        .map((q) => (q.leaseUntil && q.leaseUntil > q.dueAt ? q.leaseUntil : q.dueAt))
        .filter((d) => d.getUTCFullYear() < 9999);
      return times.length ? new Date(Math.min(...times.map((d) => d.getTime()))) : null;
    },
  };
}

export type MemoryStore = ReturnType<typeof memoryStore>;
