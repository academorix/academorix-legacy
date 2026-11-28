import type { OversightApi, VisitPack, VisitPackItem } from "@academorix/oversight-api";
import { createFixtureOversightApi } from "@academorix/oversight-api/fixture";
import { afterEach, describe, expect, it } from "vitest";

import { createFakeDeviceFiles } from "../device/files";
import { createFakeLocation } from "../device/location";
import { createFakeNetwork } from "../device/network";
import { createFakePush } from "../device/push";
import { createFakeRealtime } from "../device/realtime";
import { openDataLayer, type DataLayer, type DataLayerDeps } from "../data/layer";
import { openSecureStore } from "../data/store";
import { syncedRecords } from "../data/sync";
import {
  createMemorySecrets,
  createNodeSqliteHost,
  seededRandom,
  type NodeSqliteHost,
} from "../data/testing/node-sqlite-host";
import { prng } from "../outbox/testing/kit";
import {
  changeSubjectOf,
  planAnswer,
  planClose,
  planFinding,
  planNote,
  planStart,
  visitRecordKey,
} from "./actions";
import { createVisitJournal } from "./journal";
import { discardChange, loadVisit, performAction, pruneVisitJournal } from "./visit-store";
import { deriveVisitWork, syncVisitOf, visitPackOf, type VisitWork } from "./work";

/*
 * The inspector's flows on the phone (M2, ACA-1329): the journal, the visit read from the pack and
 * the journal, the plans checked by the contract's rules, and the whole path through the data layer
 * to the fixture's server: arrive, answer, a finding, a note, with a signal and without one, a
 * refusal discarded, and a visit forgotten once nothing waits for it.
 */

const hosts: NodeSqliteHost[] = [];
afterEach(() => {
  for (const h of hosts.splice(0)) h.dispose();
});

async function signedInInspector(): Promise<{ api: OversightApi; officialId: string }> {
  const api = createFixtureOversightApi({ latencyMs: 0, authorityId: "auth_nysa" });
  const demo = api.demo;
  if (!demo) throw new Error("the fixture has a demo extension");
  const official = (await demo.listDemoOfficials()).filter((o) => o.role === "inspector")[1];
  if (!official) throw new Error("no inspector");
  await demo.signInAs({ officialId: official.id, idempotencyKey: "sign-in-inspector" });
  return { api, officialId: official.id };
}

function deps(api: OversightApi, online = true): DataLayerDeps {
  const host = createNodeSqliteHost();
  hosts.push(host);
  let ids = 0;
  return {
    host,
    secrets: createMemorySecrets(),
    random: seededRandom(3),
    api,
    services: {
      push: createFakePush(),
      realtime: createFakeRealtime(),
      location: createFakeLocation(),
      files: createFakeDeviceFiles(),
      network: createFakeNetwork(online),
    },
    // Timers that never fire by themselves: the tests flush the outbox when they mean to.
    timers: { set: () => () => undefined },
    now: () => Date.parse("2026-11-14T08:00:00Z"),
    unit: prng(4),
    newId: () => `id_${(ids += 1)}`,
    app: { appVersion: "0.1.0 (1)", locale: "en" },
  };
}

async function workOf(layer: DataLayer, inspectionId: string): Promise<VisitWork> {
  const records = await loadVisit(layer.store.db, inspectionId);
  return deriveVisitWork({
    inspectionId,
    ...records,
    outbox: layer.outbox.snapshot().items,
    today: records.visit?.row.date ?? "2026-11-14",
  });
}

/** A visit of today whose pack is on the phone and which has not started. */
async function visitToDo(layer: DataLayer): Promise<{ id: string; pack: VisitPack }> {
  await layer.sync();
  const packs = await syncedRecords(layer.store.db, "visit_pack");
  for (const row of packs) {
    const pack = visitPackOf(row.body);
    const work = await workOf(layer, row.id);
    if (pack && work.visit?.stop && !work.started && !work.closed) return { id: row.id, pack };
  }
  throw new Error("no visit to do today");
}

const outcomeItem = (pack: VisitPack): VisitPackItem => {
  const item = pack.items.find((i) => i.type === "outcome");
  if (!item) throw new Error("no outcome item");
  return item;
};

const at = "2026-11-14T08:05:00.000Z";

describe("the visit journal", () => {
  it("numbers a visit's rows, links them to the outbox, and forgets a discarded or pruned one", async () => {
    const host = createNodeSqliteHost();
    hosts.push(host);
    const store = await openSecureStore({
      host,
      secrets: createMemorySecrets(),
      random: seededRandom(1),
      ownerId: "off_1",
    });
    const journal = createVisitJournal(store.db);
    const a = await journal.append("ins_a", { kind: "start", itemKey: null, body: {} }, 1);
    const b = await journal.append(
      "ins_a",
      { kind: "note", itemKey: null, body: { text: "Gate locked" } },
      2,
    );
    const c = await journal.append("ins_b", { kind: "start", itemKey: null, body: {} }, 3);
    expect([a.seq, b.seq, c.seq]).toEqual([1, 2, 1]);
    await journal.linkOutbox("ins_a", 2, "ob_2");
    expect((await journal.list("ins_a")).map((e) => e.outboxId)).toEqual([null, "ob_2"]);
    expect(await journal.removeByOutbox("ob_2")).toBe(1);
    expect((await journal.list("ins_a")).length).toBe(1);
    expect(await journal.prune(new Set(["ins_b"]))).toBe(1);
    expect(await journal.visits()).toEqual(["ins_b"]);
    await store.close();
  });
});

describe("the plans", () => {
  it("refuse what the visit cannot take yet, and what names a person", async () => {
    const { api, officialId } = await signedInInspector();
    const layer = await openDataLayer(officialId, deps(api));
    const { id, pack } = await visitToDo(layer);
    const work = await workOf(layer, id);
    const item = outcomeItem(pack);
    const answer = {
      itemKey: item.key,
      value: { kind: "outcome" as const, answer: "met" as const },
    };
    const context = { today: work.visit?.row.date ?? "", capturedAt: at };
    expect(planAnswer(work, answer, context)).toEqual({ ok: false, problem: "not_started" });
    expect(planClose(work, { receipt: "received", integrity: { offered: "none" } })).toMatchObject({
      ok: false,
      problem: "not_started",
    });

    const started: VisitWork = { ...work, started: true };
    expect(
      planAnswer(
        started,
        { itemKey: item.key, value: { kind: "outcome", answer: "not_seen" } },
        context,
      ),
    ).toEqual({ ok: false, problem: "reason_needed", field: "reason" });
    expect(
      planAnswer(
        started,
        { ...answer, note: "Spoke to the coach, call him on 050 123 4567" },
        context,
      ),
    ).toEqual({ ok: false, problem: "names_person", field: "note" });
    expect(planAnswer(started, { ...answer, itemKey: "no_such_item" }, context)).toMatchObject({
      problem: "unknown_item",
    });
    const ok = planAnswer(started, answer, context);
    if (!ok.ok) throw new Error(ok.problem);
    expect(ok.planned.draft).toMatchObject({
      recordKey: visitRecordKey(id),
      call: "submitItemAnswer",
      input: { inspectionId: id, itemKey: item.key, packVersionId: pack.packRef.packVersionId },
    });
    expect(ok.planned.journal.body.outcome).toBe("met");
    // A finding is only for an item that is not met.
    expect(
      planFinding(started, {
        itemKey: item.key,
        what: "Gap in the fence",
        severity: item.severity,
        fixedWhileThere: false,
        academyTold: true,
      }),
    ).toMatchObject({ ok: false, problem: "not_met_only" });
    expect(planNote(work, "   ")).toEqual({ ok: false, problem: "empty", field: "text" });
    expect(planNote(work, "x".repeat(501))).toMatchObject({ problem: "too_long" });
    await layer.close();
  });

  it("hold a finding's severity to the pack's: it may only be raised", async () => {
    const { api, officialId } = await signedInInspector();
    const layer = await openDataLayer(officialId, deps(api));
    const { id, pack } = await visitToDo(layer);
    const base = outcomeItem(pack);
    const major: VisitPackItem = { ...base, severity: "major" };
    const work = deriveVisitWork({
      inspectionId: id,
      pack: { ...pack, items: [major] },
      visit: null,
      entries: [
        { inspectionId: id, seq: 1, kind: "start", itemKey: null, body: {}, outboxId: null, at: 1 },
        {
          inspectionId: id,
          seq: 2,
          kind: "answer",
          itemKey: major.key,
          body: { value: { kind: "outcome", answer: "not_met" }, outcome: "not_met" },
          outboxId: null,
          at: 2,
        },
      ],
      outbox: [],
      today: "2026-11-14",
    });
    expect(work.missing).toEqual([{ itemKey: major.key, kind: "finding_missing" }]);
    const draft = {
      itemKey: major.key,
      what: "The fence has a gap by the junior pitch",
      fixedWhileThere: false,
      academyTold: true,
    };
    expect(planFinding(work, { ...draft, severity: "minor" })).toEqual({
      ok: false,
      problem: "below_pack",
      field: "severity",
    });
    const same = planFinding(work, { ...draft, severity: "major" });
    const raised = planFinding(work, { ...draft, severity: "critical" });
    expect(same.ok && "severity" in same.planned.draft.input).toBe(false);
    expect(raised.ok && raised.planned.draft.input.severity).toBe("critical");
    await layer.close();
  });
});

describe("the inspector's visit through the data layer", () => {
  it("arrives, answers and notes with a signal: each action reaches the server once, in order", async () => {
    const { api, officialId } = await signedInInspector();
    const layer = await openDataLayer(officialId, deps(api));
    const { id, pack } = await visitToDo(layer);
    const target = {
      db: layer.store.db,
      enqueue: (d: Parameters<DataLayer["enqueue"]>[0]) => layer.enqueue(d),
    };

    const start = planStart(await workOf(layer, id));
    if (!start.ok) throw new Error(start.problem);
    await performAction(target, id, start.planned, 1);
    await layer.outbox.flush();
    let work = await workOf(layer, id);
    expect(work.started).toBe(true);
    expect(work.startState).toBe("sent");

    const item = outcomeItem(pack);
    const answer = planAnswer(
      work,
      { itemKey: item.key, value: { kind: "outcome", answer: "met" } },
      { today: work.visit?.row.date ?? "", capturedAt: at },
    );
    if (!answer.ok) throw new Error(answer.problem);
    const kept = await performAction(target, id, answer.planned, 2);
    // The answer's `seq` is its journal row's number, the device's own sequence.
    expect(kept.item.input.seq).toBe(kept.entry.seq);
    const note = planNote(work, "Gate to the car park was locked on arrival.");
    if (!note.ok) throw new Error(note.problem);
    await performAction(target, id, note.planned, 3);
    // Keeping an item kicks the runner, which may already be sending: flush until nothing waits.
    for (let i = 0; i < 3 && layer.outbox.snapshot().pending > 0; i += 1)
      await layer.outbox.flush();
    expect(layer.outbox.snapshot()).toMatchObject({ pending: 0, failed: 0 });

    work = await workOf(layer, id);
    const w = work.items.find((x) => x.item.key === item.key);
    expect(w?.answer).toMatchObject({ outcome: "met", state: "sent" });
    expect(work.totals.answered).toBe(1);
    expect(work.notes.map((n) => n.state)).toEqual(["sent"]);
    const notes = await api.getQuickNotes();
    expect(notes.notes.some((n) => n.inspectionId === id)).toBe(true);
    await layer.close();
  });

  it("keeps everything on the phone with no signal, and shows it waiting until it is sent", async () => {
    const { api, officialId } = await signedInInspector();
    const d = deps(api, false);
    const layer = await openDataLayer(officialId, d);
    const { id, pack } = await visitToDo(layer);
    const target = {
      db: layer.store.db,
      enqueue: (x: Parameters<DataLayer["enqueue"]>[0]) => layer.enqueue(x),
    };
    const start = planStart(await workOf(layer, id));
    if (!start.ok) throw new Error(start.problem);
    await performAction(target, id, start.planned, 1);
    let work = await workOf(layer, id);
    expect(work.started).toBe(true);
    expect(work.startState).toBe("waiting");
    const item = outcomeItem(pack);
    const answer = planAnswer(
      work,
      { itemKey: item.key, value: { kind: "outcome", answer: "met" } },
      { today: work.visit?.row.date ?? "", capturedAt: at },
    );
    if (!answer.ok) throw new Error(answer.problem);
    await performAction(target, id, answer.planned, 2);
    work = await workOf(layer, id);
    expect(work.waiting).toBe(2);
    expect(layer.outbox.snapshot().items.map((i) => i.call)).toEqual([
      "startVisit",
      "submitItemAnswer",
    ]);
    // The app is stopped and opened again: what was kept is still there, still waiting.
    await layer.close();
    const reopened = await openDataLayer(officialId, d);
    work = await workOf(reopened, id);
    expect(work.items.find((x) => x.item.key === item.key)?.answer?.state).toBe("waiting");
    // The signal is back: sent in the order they were made.
    expect(await reopened.outbox.flush()).toMatchObject({ sent: 2, failed: 0 });
    work = await workOf(reopened, id);
    expect(work.waiting).toBe(0);
    expect(work.startState).toBe("sent");
    await reopened.close();
  });

  it("shows a refused arrival, and discarding it takes it off the visit too", async () => {
    const { api, officialId } = await signedInInspector();
    const layer = await openDataLayer(officialId, deps(api));
    await layer.sync();
    const visits = await syncedRecords(layer.store.db, "visit");
    // A visit of a later day: the server refuses to start it today (`not_today`).
    const later = visits.find((v) => syncVisitOf(v.body)?.stop === null);
    if (!later) throw new Error("no visit of a later day");
    const target = {
      db: layer.store.db,
      enqueue: (x: Parameters<DataLayer["enqueue"]>[0]) => layer.enqueue(x),
    };
    // The phone keeps no pack for a later day; the arrival is sent as it would be from an old screen.
    const { item } = await performAction(
      target,
      later.id,
      {
        journal: { kind: "start", itemKey: null, body: {} },
        draft: {
          recordKey: visitRecordKey(later.id),
          call: "startVisit",
          input: { inspectionId: later.id },
        },
      },
      1,
    );
    await layer.outbox.flush();
    let after = await workOf(layer, later.id);
    expect(after.startState).toBe("failed");
    expect(after.started).toBe(false);
    expect(changeSubjectOf(layer.outbox.snapshot().items[0]!)).toEqual({
      kind: "start",
      inspectionId: later.id,
      itemKey: null,
    });
    await discardChange(layer.store.db, layer.outbox, item.id);
    after = await workOf(layer, later.id);
    expect(after.startState).toBeNull();
    expect(layer.outbox.snapshot().items).toEqual([]);
    await layer.close();
  });

  it("forgets the journal of a visit the phone no longer keeps, once nothing waits for it", async () => {
    const { api, officialId } = await signedInInspector();
    const layer = await openDataLayer(officialId, deps(api, false));
    await layer.sync();
    const journal = createVisitJournal(layer.store.db);
    await journal.append("ins_gone", { kind: "note", itemKey: null, body: { text: "x" } }, 1);
    await journal.append("ins_waiting", { kind: "note", itemKey: null, body: { text: "y" } }, 1);
    const removed = await pruneVisitJournal(layer.store.db, [
      { recordKey: visitRecordKey("ins_waiting") },
    ]);
    expect(removed).toBe(1);
    expect(await journal.visits()).toEqual(["ins_waiting"]);
    await layer.close();
  });
});
