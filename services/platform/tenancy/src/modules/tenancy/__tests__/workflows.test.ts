import { withTenant } from "@academorix/db";
import { createEngine, postgresStore, type Engine } from "@academorix/workflows";
import { fakeClock, type FakeClock } from "@academorix/workflows/testing";
import { beforeAll, describe, expect, it } from "vitest";
import { tenancy } from "~encore/clients";

import { authAs, grant, testSlug } from "#lib/testing";
import { ScopeRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { saveNode } from "../services/tree.service";
import {
  provisionRunId,
  provisionScopeNode,
  startProvisionIn,
} from "../services/workflows.service";

/*
 * Crash / resume of a durable workflow run on the real Postgres store (BL 14.15,
 * cbc6fc6270:docs/plans/workflows.md "Testing helpers": kill between commit and next step → the tick /
 * sweeper finishes the run exactly once).
 *
 * The run is `provision-scope-node`: a node's provisioning run is started in the transaction
 * that created the node; the request then drives it inline. These tests stop the process at
 * each point that can be lost — after the commit, after a worker claimed a step, after a step
 * committed but before its events were published — and prove the engine (the same store and
 * workflow as production, a hand-moved clock, a recording publisher) finishes the run once:
 * the node ends active, each step's effect lands once and each event is published once.
 *
 * `drive(runId)` limits every claim to the run under test, so runs left by other tests in this
 * service's database are never touched.
 */

const LEASE_MS = 300_000;

async function provision(label: string) {
  const slug = testSlug(label);
  const t = await tenancy.provisionTenant({
    accountId: null,
    accountName: `${label} group`,
    slug,
    name: `${label} academy`,
    businessType: "academy",
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [{ sportKey: "football", enabled: true }],
    flags: {},
    scopeConfig: { enabled: ["academy", "branch", "team"] },
  });
  const owner = authAs({ tenantID: t.tenantId, grants: [grant("owner", t.rootPath)] });
  return { ...t, owner };
}

type Tenant = Awaited<ReturnType<typeof provision>>;

interface Published {
  topic: string;
  payload: { scopeId?: string; id?: string; kind?: string; op?: string };
  eventId: string;
}

/** An engine over this service's own database, with a hand-moved clock and a recorder. */
async function harness() {
  const orm = await getOrm();
  const published: Published[] = [];
  const broker = { down: false };
  // The clock starts a second after the commit that queued the first step.
  const clock: FakeClock = fakeClock(new Date(Date.now() + 1_000));
  const engine: Engine = createEngine({
    store: postgresStore(orm),
    workflows: [provisionScopeNode],
    now: clock.now,
    leaseMs: LEASE_MS,
    publish: async (topic, payload, { eventId }) => {
      if (broker.down) throw new Error("broker unreachable");
      published.push({ topic, payload: payload as Published["payload"], eventId });
    },
  });
  /** A worker claims the run's due rows and dies before its transaction commits. */
  const deadWorkerClaims = (runId: string) =>
    postgresStore(orm).claim(clock.now(), LEASE_MS, 10, runId);
  return { orm, engine, clock, published, broker, deadWorkerClaims };
}

/**
 * What a create request commits before it would drive the run inline: the node (status
 * `provisioning`) and its run, in one transaction. The "process" stops right after.
 */
async function createNodeThenCrash(t: Tenant, name: string): Promise<string> {
  const orm = await getOrm();
  return withTenant(orm, { tenantID: t.tenantId }, async (em) => {
    const saved = await saveNode(em, t.tenantId, {
      type: "branch",
      parentId: t.rootScopeId,
      name,
    });
    await startProvisionIn(em, t.tenantId, t.owner.userID, saved.node.id);
    return saved.node.id;
  });
}

async function nodeStatus(t: Tenant, scopeId: string) {
  const orm = await getOrm();
  const n = await withTenant(orm, { tenantID: t.tenantId }, (em) =>
    em.findOne(ScopeRow, { id: scopeId as never }),
  );
  return n?.status ?? null;
}

async function outboxOf(t: Tenant, runId: string) {
  const orm = await getOrm();
  return withTenant(orm, { tenantID: t.tenantId }, (em) =>
    em.execute<{ topic: string; published_at: Date | null }[]>(
      `SELECT topic, published_at FROM workflow_outbox WHERE run_id = ? ORDER BY created_at, id`,
      [runId],
    ),
  );
}

const scopeEvents = (published: Published[], scopeId: string) =>
  published
    .filter((p) => p.topic === "scope-changed" && p.payload.scopeId === scopeId)
    .map((p) => p.payload.kind);

const liveNotices = (published: Published[], scopeId: string) =>
  published
    .filter((p) => p.topic === "record-changed" && p.payload.id === scopeId)
    .map((p) => p.payload.op);

describe("provision-scope-node: crash and resume (BL 14.15)", () => {
  let T: Tenant;

  beforeAll(async () => {
    T = await provision("wc");
  });

  it("finishes a run whose request died after the commit and whose workers died after claiming, exactly once", async () => {
    const scopeId = await createNodeThenCrash(T, "Crash Campus");
    const runId = provisionRunId(scopeId);
    const h = await harness();

    // The commit happened and nothing ran: the node waits, its run holds the first step.
    expect(await nodeStatus(T, scopeId)).toBe("provisioning");
    const started = await h.engine.getRun({ tenantID: T.tenantId }, runId);
    expect(started?.run).toMatchObject({ state: "running", actor: T.owner.userID });
    expect(started?.steps.map((s) => [s.step, s.state, s.attempt])).toEqual([
      ["announce-created", "due", 0],
    ]);

    // A worker claims `announce-created` and dies mid-step: its transaction never commits.
    const first = await h.deadWorkerClaims(runId);
    expect(first.map((q) => [q.step, q.kind, q.claims])).toEqual([
      ["announce-created", "invoke", 1],
    ]);
    expect(await h.engine.drive(runId)).toBe(0); // leased: nobody runs it twice
    h.clock.advance(LEASE_MS - 1_000);
    expect(await h.engine.drive(runId)).toBe(0); // still inside the lease
    expect(h.published).toEqual([]);

    // The lease runs out: the next tick takes the step over, and stops after it (crash 2).
    h.clock.advance("2s");
    expect(await h.engine.drive(runId, 1)).toBe(1);
    expect(scopeEvents(h.published, scopeId)).toEqual(["created"]);
    expect(liveNotices(h.published, scopeId)).toEqual(["create"]);
    expect(await nodeStatus(T, scopeId)).toBe("provisioning");

    // A worker claims `activate` and dies too.
    const second = await h.deadWorkerClaims(runId);
    expect(second.map((q) => [q.step, q.kind, q.claims])).toEqual([["activate", "invoke", 1]]);
    expect(await h.engine.drive(runId)).toBe(0);
    expect(await nodeStatus(T, scopeId)).toBe("provisioning");

    // The sweeper re-claims it after the lease and the run ends.
    h.clock.advance(LEASE_MS + 1_000);
    expect(await h.engine.drive(runId)).toBeGreaterThan(0);
    expect(await nodeStatus(T, scopeId)).toBe("active");
    const done = await h.engine.getRun({ tenantID: T.tenantId }, runId);
    expect(done?.run).toMatchObject({
      state: "done",
      error: null,
      result: { scopeId, status: "active" },
    });
    // Each crash counted as an attempt; each step's effect landed once.
    expect(done?.steps.map((s) => [s.step, s.state, s.attempt])).toEqual([
      ["announce-created", "done", 2],
      ["activate", "done", 2],
    ]);

    // Nothing is left: more ticks, hours later, run nothing and publish nothing new.
    h.clock.advance("2h");
    expect(await h.engine.drive(runId)).toBe(0);
    expect(scopeEvents(h.published, scopeId)).toEqual(["created", "activated"]);
    expect(liveNotices(h.published, scopeId)).toEqual(["create", "update"]);
    expect(new Set(h.published.map((p) => p.eventId)).size).toBe(h.published.length);
    expect((await outboxOf(T, runId)).every((r) => r.published_at !== null)).toBe(true);
  });

  it("publishes the events of steps that committed before the process died, once, from the outbox", async () => {
    const scopeId = await createNodeThenCrash(T, "Outbox Campus");
    const runId = provisionRunId(scopeId);
    const h = await harness();

    // Both steps commit, but every publish after them is lost (the process dies first).
    h.broker.down = true;
    expect(await h.engine.drive(runId)).toBeGreaterThan(0);
    expect(await nodeStatus(T, scopeId)).toBe("active");
    expect((await h.engine.getRun({ tenantID: T.tenantId }, runId))?.run.state).toBe("done");
    expect(h.published).toEqual([]);
    // Both steps commit in the same instant of the test clock: compare as sets, not in order.
    const pending = await outboxOf(T, runId);
    expect(pending.map((r) => r.topic).sort()).toEqual([
      "record-changed",
      "record-changed",
      "scope-changed",
      "scope-changed",
    ]);
    expect(pending.every((r) => r.published_at === null)).toBe(true);

    // Not before its retry time: the leftover publish waits for the outbox row's due time.
    h.broker.down = false;
    expect(await h.engine.drive(runId)).toBe(0);

    // The tick picks the leftovers up and publishes each one once.
    h.clock.advance("1m");
    expect(await h.engine.drive(runId)).toBe(1);
    expect(scopeEvents(h.published, scopeId).sort()).toEqual(["activated", "created"]);
    expect(liveNotices(h.published, scopeId).sort()).toEqual(["create", "update"]);
    expect(new Set(h.published.map((p) => p.eventId)).size).toBe(4);
    expect((await outboxOf(T, runId)).every((r) => r.published_at !== null)).toBe(true);

    h.clock.advance("1h");
    expect(await h.engine.drive(runId)).toBe(0);
    expect(h.published).toHaveLength(4);
  });

  it("does not run a duplicate start or a replay of a finished run", async () => {
    const scopeId = await createNodeThenCrash(T, "Replay Campus");
    const runId = provisionRunId(scopeId);
    const h = await harness();
    expect(await h.engine.drive(runId)).toBeGreaterThan(0);
    expect(h.published).toHaveLength(4);

    // A retried request starts the same run id again: the finished run answers, nothing runs.
    const orm = await getOrm();
    await withTenant(orm, { tenantID: T.tenantId }, (em) =>
      startProvisionIn(em, T.tenantId, T.owner.userID, scopeId),
    );
    h.clock.advance("1h");
    expect(await h.engine.drive(runId)).toBe(0);
    expect(h.published).toHaveLength(4);
    const run = await h.engine.getRun({ tenantID: T.tenantId }, runId);
    expect(run?.run.state).toBe("done");
    expect(run?.steps.every((s) => s.attempt === 1)).toBe(true);
  });
});
