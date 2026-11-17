import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { safety } from "~encore/clients";

import { authAs, grant, idem } from "../../lib/testing";
import { soonSession } from "../../academy/scheduling/test-world";
import { getOrm as notificationsOrm } from "../../platform/notifications/orm";
import { INTENTS_FIRST_CHUNK, INTENTS_PER_HANDOFF, intentsPort } from "./core";
import { emergencyHandoff } from "./events";
import { careWorld, code, type CareWorld } from "./test-world";

/*
 * An emergency alert reaches EVERY recipient, however many: the safety hand-off goes to
 * notifications in chunks of 500 after a first chunk of 50 that the send request hands off itself
 * (notifications used to cut a request at 500 and answer 200).
 * A failure in a later chunk fails the call; the retry with the same key re-sends from the start
 * and the per-recipient dedupe keys keep it at exactly one alert each.
 */

const GUARDIANS = 1_200;
/** The request's first chunk (50) plus the job's first chunk (500): what is out when the job is held. */
const FIRST_PLUS_ONE_JOB_CHUNK = INTENTS_FIRST_CHUNK + INTENTS_PER_HANDOFF;
let w: CareWorld;
let adam: string;
/** The 1,200 guardians added here (the world's own guardian links come on top). */
const many = Array.from({ length: GUARDIANS }, () => newPublicId("user"));
beforeAll(async () => {
  w = await careWorld("fanout");
  adam = w.u10.athletes[0]!;
  // One child with 1,200 guardians: the alert's audience, without 1,200 rosters.
  await safety.syncAthlete(
    {
      athleteId: adam,
      scopePath: w.u10.path,
      firstName: "Adam",
      lastName: "Haddad",
      dateOfBirth: `${new Date().getUTCFullYear() - 9}-01-15`,
      athleteUserId: null,
      guardians: many.map((userId, i) => ({ userId, name: `Guardian ${i}`, isPrimary: i === 0 })),
      teams: [{ teamId: w.u10.id, teamName: "U10 Boys", teamPath: w.u10.path }],
    },
    { authData: w.owner },
  );
  // Linking a guardian is about eight statements (guardian row, directory, pickup authorisation), so
  // 1,200 of them are ~10,000 round trips: a minute on an idle box, over two on a loaded one. That is
  // the set-up's real length, not a stall, so it gets the room instead of the product code a rewrite.
}, 300_000);

// A test that times out never reaches its `finally`; restoring here keeps its spy from leaking into the next
// test (which would capture the spy as the "original" and recurse until the stack overflows).
afterEach(() => vi.restoreAllMocks());

/**
 * Emergency alerts delivered for one broadcast: in all, to distinct people, and to the 1,200
 * guardians added here.
 */
async function delivered(broadcastId: string) {
  const ids = `{${many.map((u) => fromPublicId("user", u)).join(",")}}`;
  const [r] = await withTenant(await notificationsOrm(), { tenantID: w.tenantId }, (em) =>
    em.execute<{ n: string; people: string; ours: string }[]>(
      `SELECT count(*)::text AS n, count(DISTINCT recipient_user_id)::text AS people,
              count(*) FILTER (WHERE recipient_user_id = ANY(?::uuid[]))::text AS ours
         FROM notifications WHERE kind = 'emergency_alert' AND data->>'broadcastId' = ?`,
      [ids, broadcastId],
    ),
  );
  return { alerts: Number(r!.n), people: Number(r!.people), ours: Number(r!.ours) };
}

const alert = (eventId: string) => ({
  idempotencyKey: idem(),
  kind: "lightning",
  title: "Lightning — pitch closed",
  message: "Lightning nearby. Training is paused; athletes are inside the clubhouse.",
  eventIds: [eventId],
  cancelSessions: false,
});

describe("an alert to more than 500 recipients", () => {
  it("1,200 guardians get exactly 1,200 alerts: the first 50 at once, the rest by the job", async () => {
    const session = await soonSession(w, 30);
    const startedAt = Date.now();
    const b = await safety.sendEmergencyBroadcast(alert(session), {
      authData: w.owner,
    });
    const answeredInMs = Date.now() - startedAt;
    const n = b.recipients.length;
    expect(n).toBeGreaterThan(GUARDIANS);
    // The request answers after the first chunk: live, still sending. Measured on this box (notifications spends
    // about 200 ms of round trips per recipient): a first chunk of 500 kept the coach waiting 75 to 100 s, a first
    // chunk of 50 answers in about 10 s. The bound is generous for a loaded box and far below the old wait.
    expect(answeredInMs).toBeLessThan(60_000);
    expect(b.notifiedAt).not.toBeNull();
    expect(b.handedOff).toBe(INTENTS_FIRST_CHUNK);
    expect(b.handoffCompletedAt).toBeNull();
    await vi.waitFor(
      async () => expect(await delivered(b.id)).toEqual({ alerts: n, people: n, ours: GUARDIANS }),
      { timeout: 420_000, interval: 500 },
    );
    await vi.waitFor(
      async () =>
        expect(
          (await safety.emergencyBroadcast({ id: b.id }, { authData: w.owner })).handoffCompletedAt,
        ).not.toBeNull(),
      { timeout: 20_000, interval: 500 },
    );
    // Notifications delivers one recipient at a time: 1,200 alerts are about a minute on an idle box and
    // over three on a loaded one (the shard run), so the waits are long on purpose, not a stall.
  }, 480_000);

  it("a job chunk fails once: the job is retried by itself and every recipient gets one alert (N1)", async () => {
    const req = alert(await soonSession(w, 45));
    const through = intentsPort.emit;
    let calls = 0;
    const spy = vi.spyOn(intentsPort, "emit").mockImplementation(async (r, o) => {
      calls += 1;
      if (calls === 3) throw new Error("notifications unavailable");
      return through(r, o);
    });
    try {
      const b = await safety.sendEmergencyBroadcast(req, { authData: w.owner });
      const n = b.recipients.length;
      expect(n).toBeGreaterThan(2 * INTENTS_PER_HANDOFF);
      // While the job is retrying, families who got it can see it, and it can't be discarded.
      const oneOfThem = authAs({
        tenantID: w.tenantId,
        userID: many[0]!,
        grants: [grant("guardian", w.rootPath)],
      });
      expect(
        (await safety.myEmergencyAlerts({ authData: oneOfThem })).alerts.map((x) => x.id),
      ).toContain(b.id);
      expect(
        await code(
          safety.discardEmergencyBroadcast(
            { idempotencyKey: idem(), id: b.id },
            { authData: w.owner },
          ),
        ),
      ).toBe("failed_precondition");
      // No manual retry: the job's own retry finishes it.
      await vi.waitFor(
        async () =>
          expect(
            (await safety.emergencyBroadcast({ id: b.id }, { authData: w.owner }))
              .handoffCompletedAt,
          ).not.toBeNull(),
        { timeout: 540_000, interval: 1_000 },
      );
      expect(await delivered(b.id)).toEqual({ alerts: n, people: n, ours: GUARDIANS });
      expect(calls).toBeGreaterThanOrEqual(4);
    } finally {
      spy.mockRestore();
    }
  }, 600_000); // 1,200 alerts one at a time (about 4 minutes idle) plus the failed chunk's retry

  it("the job can't be staged: the answer says so and the alert keeps 'Sending' (L1)", async () => {
    const spy = vi
      .spyOn(emergencyHandoff, "publish")
      .mockRejectedValue(new Error("pubsub unavailable"));
    try {
      const b = await safety.sendEmergencyBroadcast(alert(await soonSession(w, 60)), {
        authData: w.owner,
      });
      expect(b.restQueued).toBe(false);
      expect(spy).toHaveBeenCalledTimes(3);
      expect(b.handedOff).toBe(INTENTS_FIRST_CHUNK);
      expect(b.handoffCompletedAt).toBeNull();
    } finally {
      spy.mockRestore();
    }
  }, 180_000); // the request hands off its first 50 alerts before it answers; notifications delivers them one at a time

  it("closing the alert stops the rest of the hand-off (L2)", async () => {
    const through = intentsPort.emit;
    let calls = 0;
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    const spy = vi.spyOn(intentsPort, "emit").mockImplementation(async (r, o) => {
      calls += 1;
      if (calls === 2) await held; // the job's first chunk waits until the alert is closed
      return through(r, o);
    });
    try {
      const b = await safety.sendEmergencyBroadcast(alert(await soonSession(w, 75)), {
        authData: w.owner,
      });
      await vi.waitFor(() => expect(calls).toBe(2), { timeout: 90_000, interval: 100 });
      await safety.closeEmergencyBroadcast(
        { idempotencyKey: idem(), id: b.id },
        { authData: w.owner },
      );
      release();
      // The chunk already on its way lands; nothing after it does.
      await vi.waitFor(
        async () =>
          expect(
            (await safety.emergencyBroadcast({ id: b.id }, { authData: w.owner })).handedOff,
          ).toBe(FIRST_PLUS_ONE_JOB_CHUNK),
        // The held chunk is 500 alerts delivered one at a time, about 100 s, and `handedOff` moves only once it is done.
        { timeout: 240_000, interval: 200 },
      );
      await new Promise((r) => setTimeout(r, 3_000));
      const now = await safety.emergencyBroadcast({ id: b.id }, { authData: w.owner });
      expect(now.handedOff).toBe(FIRST_PLUS_ONE_JOB_CHUNK);
      expect(now.handoffCompletedAt).toBeNull();
      expect((await delivered(b.id)).alerts).toBe(FIRST_PLUS_ONE_JOB_CHUNK);
      expect(calls).toBe(2);
    } finally {
      release();
      spy.mockRestore();
    }
  }, 480_000); // the request's own first chunk (about 100 s) plus the held chunk (about 100 s) plus the waits
});
