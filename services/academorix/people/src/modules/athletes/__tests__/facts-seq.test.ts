import { fromPublicId, withTenant } from "@academorix/db";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { people } from "~encore/clients";

import { DeadlockException } from "@mikro-orm/core";

import {
  lockAthletesInOrder,
  publishAthleteUpdated,
  retryOnDeadlock,
} from "../services/core.service";
import { athleteUpdated, type AthleteUpdatedV1 } from "../../../infra/topics";
import { onScopeChanged } from "../listeners/subscriptions.listener";
import { getOrm } from "../../../database/orm";
import {
  buildTestWorld,
  draft,
  idem,
  untilSafetyKnowsGuardian,
  type TestWorld,
} from "../../../__tests__/testing";

/*
 * `athletes.facts_seq` (migration 17): every write to the athlete row or one of its guardian
 * links raises it in the writer's own transaction, under the athlete's row lock, and the
 * `athlete-updated` snapshot carries it (`sourceSeq`) read together with the data. Subscribers
 * order by it, so a late older `photoConsent: true` can't undo a withdrawal.
 */

let W: TestWorld;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let spy: any;
beforeAll(async () => {
  W = await buildTestWorld("seq");
  spy = vi.spyOn(athleteUpdated, "publish").mockResolvedValue("msg");
});
afterAll(() => spy.mockRestore());

const seqOf = async (athleteId: string): Promise<number> => {
  const rows = (await withTenant(await getOrm(), { tenantID: W.tenantId }, (em) =>
    em.execute(`SELECT facts_seq::text AS seq FROM athletes WHERE id = ?`, [
      fromPublicId("athlete", athleteId),
    ]),
  )) as { seq: string }[];
  return Number(rows[0]!.seq);
};
const lastEvent = (): AthleteUpdatedV1 => spy.mock.calls.at(-1)![0];

async function child() {
  const r = await people.createAthlete(draft(W.teams.u10.id) as never, { authData: W.frontDesk });
  for (const g of r.guardians) await W.claim(g.userId);
  // The Consent Centre checks the guardian itself (ACA-2584): wait until it knows them.
  for (const g of r.guardians)
    await untilSafetyKnowsGuardian(r.athlete.id, W.guardianAuth(g.userId, "Mona Nasser"));
  return r;
}

describe("athletes.facts_seq", () => {
  it("rises on every consent and link write, and each is published with its seq", async () => {
    const r = await child();
    const id = r.athlete.id;
    const mona = r.guardians[0]!.userId;
    let seq = await seqOf(id);
    const step = async (what: string, run: () => Promise<unknown>) => {
      const published = spy.mock.calls.length;
      await run();
      const next = await seqOf(id);
      expect(next, `${what} raises the seq`).toBeGreaterThan(seq);
      seq = next;
      expect(spy.mock.calls.length, `${what} publishes athlete-updated`).toBeGreaterThan(published);
      expect(lastEvent(), `${what}: the event carries the committed seq`).toMatchObject({
        athleteId: id,
        sourceSeq: seq,
      });
    };

    await step("consent withdrawal", () =>
      people.setConsents(
        { idempotencyKey: idem(), athleteId: id, consents: { photo: false } },
        { authData: W.guardianAuth(mona, "Mona Nasser") },
      ),
    );
    expect(lastEvent().photoConsent).toBe(false);

    let khalid = "";
    await step("a guardian added (photo not granted)", async () => {
      khalid = (
        await people.upsertGuardianLink(
          {
            idempotencyKey: idem(),
            athleteId: id,
            guardian: { firstName: "Khalid", lastName: "Nasser", email: `k.${idem()}@example.com` },
            relationship: "father",
          },
          { authData: W.owner },
        )
      ).userId;
    });
    await W.claim(khalid); // an invited guardian is pending until they claim; only active links suspend
    await step("a guardian suspended", () =>
      people.suspendGuardianLink(
        { idempotencyKey: idem(), athleteId: id, userId: khalid, reason: "dispute" },
        { authData: W.owner },
      ),
    );
    await step("a guardian reactivated", () =>
      people.reactivateGuardianLink(
        { idempotencyKey: idem(), athleteId: id, userId: khalid },
        { authData: W.owner },
      ),
    );
    await step("a guardian removed", () =>
      people.removeGuardianLink(
        { idempotencyKey: idem(), athleteId: id, userId: khalid },
        { authData: W.owner },
      ),
    );
  });

  it("rises on a plain write to the athlete row too (a trigger, so no writer can forget)", async () => {
    const r = await child();
    const before = await seqOf(r.athlete.id);
    await withTenant(await getOrm(), { tenantID: W.tenantId }, (em) =>
      em.execute(`UPDATE athletes SET medical_notes = 'x' WHERE id = ?`, [
        fromPublicId("athlete", r.athlete.id),
      ]),
    );
    expect(await seqOf(r.athlete.id)).toBe(before + 1);
  });

  it("follows commit order: a publisher waits for an open writer and reads one committed state", async () => {
    const r = await child();
    const id = r.athlete.id;
    const uuid = fromPublicId("athlete", id);
    const before = await seqOf(id);
    spy.mockClear();

    let opened!: () => void;
    const open = new Promise<void>((res) => (opened = res));
    let release!: () => void;
    const gate = new Promise<void>((res) => (release = res));
    const orm = await getOrm();
    // Writer: withdraw the consent in a transaction that stays open.
    const writer = withTenant(orm, { tenantID: W.tenantId }, async (em) => {
      await em.execute(
        `UPDATE guardian_links SET consents = consents || '{"photo": false}'::jsonb WHERE athlete_id = ?`,
        [uuid],
      );
      opened();
      await gate;
    });
    await open;
    // Publisher starts while the writer is open: it must not read the old data with a new seq
    // (or the reverse), so it waits for the writer's row lock.
    const publisher = publishAthleteUpdated(W.tenantId, id);
    await new Promise((res) => setTimeout(res, 400));
    expect(spy).not.toHaveBeenCalled();
    release();
    await Promise.all([writer, publisher]);
    expect(lastEvent()).toMatchObject({ sourceSeq: before + 1, photoConsent: false });

    // Two writers on the same athlete serialise: both seqs are taken, in commit order.
    const second = withTenant(orm, { tenantID: W.tenantId }, (em) =>
      em.execute(`UPDATE guardian_links SET custody_note = 'a' WHERE athlete_id = ?`, [uuid]),
    );
    const third = withTenant(orm, { tenantID: W.tenantId }, (em) =>
      em.execute(`UPDATE guardian_links SET custody_note = 'b' WHERE athlete_id = ?`, [uuid]),
    );
    await Promise.all([second, third]);
    expect(await seqOf(id)).toBe(before + 3);
  });
});

const ownedOf = async (athleteId: string) =>
  (
    (await withTenant(await getOrm(), { tenantID: W.tenantId }, (em) =>
      em.execute(
        `SELECT facts_seq::int AS s, facts_published_seq::int AS p FROM athletes WHERE id = ?`,
        [fromPublicId("athlete", athleteId)],
      ),
    )) as { s: number; p: number }[]
  )[0]!;

describe("the owed-publish marker and its sweep", () => {
  it("a committed withdrawal whose publish never happened is republished by the sweep", async () => {
    const r = await child();
    const id = r.athlete.id;
    const mona = r.guardians[0]!.userId;
    // Pub/Sub refuses once: the consent write commits, the endpoint fails, nothing is published.
    spy.mockRejectedValueOnce(new Error("pubsub unavailable"));
    spy.mockClear();
    await expect(
      people.setConsents(
        { idempotencyKey: idem(), athleteId: id, consents: { photo: false } },
        { authData: W.guardianAuth(mona, "Mona Nasser") },
      ),
    ).rejects.toBeTruthy();
    const owed = await ownedOf(id);
    expect(owed.s).toBeGreaterThan(owed.p); // the durable marker
    expect(
      spy.mock.calls.filter(
        (c: [AthleteUpdatedV1]) => c[0].athleteId === id && c[0].photoConsent === false,
      ),
    ).toHaveLength(1); // the refused attempt

    spy.mockClear();
    const out = await people.sweepOwedFacts();
    expect(out.republished).toBeGreaterThanOrEqual(1);
    const mine = spy.mock.calls
      .map((c: [AthleteUpdatedV1]) => c[0])
      .filter((e: AthleteUpdatedV1) => e.athleteId === id);
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({ photoConsent: false, sourceSeq: owed.s });
    const after = await ownedOf(id);
    expect(after.p).toBe(after.s); // cleared; and the marking didn't raise the seq itself
    expect(after.s).toBe(owed.s);
  });

  it("a bulk scope rewrite (the rebase statement) leaves athletes owed, so a dead handler loses nothing", async () => {
    const r = await child();
    const id = r.athlete.id;
    await people.sweepOwedFacts(); // the claim above moved link status: settle first
    expect((await ownedOf(id)).p).toBe((await ownedOf(id)).s);
    await withTenant(await getOrm(), { tenantID: W.tenantId }, (em) =>
      em.execute(`UPDATE athletes SET scope_path = scope_path WHERE id = ?`, [
        fromPublicId("athlete", id),
      ]),
    );
    const owed = await ownedOf(id);
    expect(owed.s).toBeGreaterThan(owed.p);
    spy.mockClear();
    await people.sweepOwedFacts();
    expect(
      spy.mock.calls
        .map((c: [AthleteUpdatedV1]) => c[0])
        .find((e: AthleteUpdatedV1) => e.athleteId === id),
    ).toMatchObject({ sourceSeq: owed.s });
  });
});

describe("owed snapshots after a commit whose publish never ran", () => {
  it("a consent withdrawal committed without any publish call is republished by the sweep", async () => {
    const r = await child();
    const id = r.athlete.id;
    await people.sweepOwedFacts(); // settle the claim's own link writes
    // The writer's transaction committed and the process died before it could publish: the
    // write is made directly, no publish is attempted at all.
    await withTenant(await getOrm(), { tenantID: W.tenantId }, (em) =>
      em.execute(
        `UPDATE guardian_links SET consents = jsonb_set(consents, '{photo}', 'false') WHERE athlete_id = ?`,
        [fromPublicId("athlete", id)],
      ),
    );
    const owed = await ownedOf(id);
    expect(owed.s).toBeGreaterThan(owed.p);
    spy.mockClear();
    await people.sweepOwedFacts();
    const mine = spy.mock.calls
      .map((c: [AthleteUpdatedV1]) => c[0])
      .filter((e: AthleteUpdatedV1) => e.athleteId === id);
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({ photoConsent: false, sourceSeq: owed.s });
    expect((await ownedOf(id)).p).toBe(owed.s);
    // Nothing is owed any more: a second sweep republishes nothing for it.
    spy.mockClear();
    await people.sweepOwedFacts();
    expect(spy.mock.calls.filter((c: [AthleteUpdatedV1]) => c[0].athleteId === id)).toHaveLength(0);
  });

  it("a scope move whose publishing died halfway: the redelivery loses nothing, the sweep finishes it", async () => {
    await child();
    await child();
    await people.sweepOwedFacts();
    const owedHere = async () =>
      (
        (await withTenant(await getOrm(), { tenantID: W.tenantId }, (em) =>
          em.execute(`SELECT id FROM athletes WHERE facts_seq > facts_published_seq`),
        )) as { id: string }[]
      ).length;
    expect(await owedHere()).toBe(0);
    // People places an athlete on its branch node.
    const oldPath = W.branch.path;
    const newPath = `${W.branch2.path}.moved`;
    const move = {
      version: 1 as const,
      tenantId: W.tenantId,
      scopeId: W.branch.id,
      kind: "moved" as const,
      type: "branch",
      path: newPath,
      oldPath,
      occurredAt: new Date().toISOString(),
    };
    // Pub/Sub accepts the first snapshot and refuses the second: the rows are committed moved.
    let calls = 0;
    spy.mockImplementation(async () => {
      if (++calls === 2) throw new Error("pubsub unavailable");
      return "msg";
    });
    try {
      await expect(onScopeChanged(move)).rejects.toThrow("pubsub unavailable");
      const left = await owedHere();
      expect(left).toBeGreaterThanOrEqual(1); // the unpublished ones stay owed
      // The redelivery finds nothing under the old path any more, and must not clear the marker.
      spy.mockResolvedValue("msg");
      spy.mockClear();
      await onScopeChanged(move);
      expect(await owedHere()).toBe(left);
      // The sweep publishes exactly the owed ones, with the new scope path.
      const out = await people.sweepOwedFacts();
      expect(out.republished).toBeGreaterThanOrEqual(left);
      expect(await owedHere()).toBe(0);
      const sent = spy.mock.calls.map((c: [AthleteUpdatedV1]) => c[0]);
      expect(sent.length).toBeGreaterThanOrEqual(left);
      for (const e of sent) expect(e.scopePath.startsWith(newPath)).toBe(true);
    } finally {
      spy.mockReset();
      spy.mockResolvedValue("msg");
    }
  });
});

describe("people.athleteFacts versions", () => {
  it("returns, for every athlete, the very facts_seq the database holds (one id set for both reads)", async () => {
    await child();
    const out = await people.athleteFacts({ authData: W.owner });
    const rows = (await withTenant(await getOrm(), { tenantID: W.tenantId }, (em) =>
      em.execute(`SELECT id, facts_seq::text AS s FROM athletes`),
    )) as { id: string; s: string }[];
    expect(out.athletes.length).toBe(rows.length);
    const db = new Map(rows.map((r) => [r.id, Number(r.s)]));
    for (const x of out.athletes) {
      expect(x.factsSeq).toBeGreaterThan(0);
      expect(x.factsSeq).toBe(db.get(fromPublicId("athlete", x.athleteId)));
    }
  });
});

describe("lock order and deadlock retry", () => {
  it("writers locking the same athletes in opposite orders don't deadlock", async () => {
    const a = (await child()).athlete.id;
    const b = (await child()).athlete.id;
    const orm = await getOrm();
    const lock = (ids: string[]) =>
      withTenant(orm, { tenantID: W.tenantId }, async (em) => {
        await lockAthletesInOrder(em, ids);
        await new Promise((res) => setTimeout(res, 150));
      });
    for (let i = 0; i < 4; i++) await Promise.all([lock([a, b]), lock([b, a])]);
    expect(await seqOf(a)).toBeGreaterThan(0); // both finished: no deadlock victim
  });

  it("a deadlock victim is retried once", async () => {
    let calls = 0;
    const out = await retryOnDeadlock(async () => {
      if (++calls === 1) throw new DeadlockException(new Error("deadlock detected"));
      return "done";
    });
    expect(out).toBe("done");
    expect(calls).toBe(2);
  });
});
