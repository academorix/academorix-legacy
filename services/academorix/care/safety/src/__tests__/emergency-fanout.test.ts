import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { safety } from "~encore/clients";

import { idem } from "#lib/testing";
import { soonSession } from "../../../../operations/scheduling/src/__tests__/test-world";
import { getOrm as notificationsOrm } from "../../../../../platform/notifications/src/database/orm";
import { intentsPort } from "../modules/read_model/services/core.service";
import {
  chunksFor,
  handedOffAfter,
} from "../modules/emergency/listeners/emergency-handoff.listener";
import { getOrm as safetyOrm } from "../database/orm";
import { emergencyHandoff } from "../infra/topics";
import { careWorld, code, settled, type CareWorld } from "./test-world";

/*
 * An emergency alert reaches EVERY recipient, however many: the request only stores the alert and
 * answers ("Sending to N"); the `emergency-handoff` job hands the recipients to notifications in
 * chunks (the platform's first chunk, default 50, then HANDOFF_CHUNK), each keyed per recipient
 * (ACA-2190, ACA-911). A failure in a chunk is retried by
 * the job itself and the per-recipient dedupe keys keep it at exactly one alert each.
 */

const GUARDIANS = 1_200;
let w: CareWorld;
let adam: string;
/** The 1,200 guardians added here (the world's own guardian links come on top). */
const many = Array.from({ length: GUARDIANS }, () => newPublicId("user"));
beforeAll(async () => {
  w = await careWorld("fanout");
  adam = w.u10.athletes[0]!;
  // One child with 1,200 guardians: the alert's audience, without 1,200 rosters. The child is synced
  // with its first guardian; the other 1,199 links are written in one statement each table
  // (`linkGuardian` is about eight statements per guardian, ~10,000 round trips for 1,200).
  await safety.syncAthlete(
    {
      athleteId: adam,
      scopePath: w.u10.path,
      firstName: "Adam",
      lastName: "Haddad",
      dateOfBirth: `${new Date().getUTCFullYear() - 9}-01-15`,
      athleteUserId: null,
      guardians: [{ userId: many[0]!, name: "Guardian 0", isPrimary: true }],
      teams: [{ teamId: w.u10.id, teamName: "U10 Boys", teamPath: w.u10.path }],
    },
    { authData: w.owner },
  );
  const rest = many.slice(1);
  const users = `{${rest.map((u) => fromPublicId("user", u)).join(",")}}`;
  const names = `{${rest.map((_, i) => `"Guardian ${i + 1}"`).join(",")}}`;
  const tenant = fromPublicId("tenant", w.tenantId);
  await withTenant(await safetyOrm(), w.owner, async (em) => {
    await em.execute(
      `INSERT INTO athlete_guardians (athlete_id, user_id, tenant_id, is_primary, updated_at)
       SELECT ?::uuid, u, ?::uuid, false, now() FROM unnest(?::uuid[]) AS u
       ON CONFLICT DO NOTHING`,
      [fromPublicId("athlete", adam), tenant, users],
    );
    await em.execute(
      `INSERT INTO directory (tenant_id, user_id, name, kind, office, updated_at)
       SELECT ?::uuid, u, n, 'guardian', false, now()
         FROM unnest(?::uuid[], ?::text[]) AS t(u, n)
       ON CONFLICT DO NOTHING`,
      [tenant, users, names],
    );
  });
}, 60_000);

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

describe("an alert to more than 1,000 recipients", () => {
  it("1,200 guardians get exactly 1,200 alerts: the request answers at once, the job does the rest", async () => {
    const b = await safety.sendEmergencyBroadcast(alert(await soonSession(w, 30)), {
      authData: w.owner,
    });
    const n = b.recipients.length;
    expect(n).toBeGreaterThan(GUARDIANS);
    // The request answers before anyone was handed off: sending to everyone.
    expect(b.notifiedAt).toBeNull();
    expect(b.handedOff).toBe(0);
    expect(b.handoffCompletedAt).toBeNull();
    expect(b.handoffRequestedAt).not.toBeNull();
    expect(b.restQueued).toBe(true);
    await vi.waitFor(
      async () => expect(await delivered(b.id)).toEqual({ alerts: n, people: n, ours: GUARDIANS }),
      { timeout: 60_000, interval: 500 },
    );
    const done = await settled(w, b.id, 20_000);
    expect(done.handedOff).toBe(n);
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
      expect(n).toBeGreaterThan(handedOffAfter(2));
      // Once the first chunk is confirmed the alert is live for staff, and it can't be discarded.
      await vi.waitFor(
        async () =>
          expect(
            (await safety.emergencyBroadcast({ id: b.id }, { authData: w.owner })).notifiedAt,
          ).not.toBeNull(),
        { timeout: 60_000, interval: 200 },
      );
      expect(
        await code(
          safety.discardEmergencyBroadcast(
            { idempotencyKey: idem(), id: b.id },
            { authData: w.owner },
          ),
        ),
      ).toBe("failed_precondition");
      // No manual retry: the job's own retry finishes it.
      await settled(w, b.id, 540_000);
      expect(await delivered(b.id)).toEqual({ alerts: n, people: n, ours: GUARDIANS });
      // One emit per chunk, plus the failed one sent again.
      expect(calls).toBeGreaterThanOrEqual(chunksFor(n) + 1);
    } finally {
      spy.mockRestore();
    }
  }, 90_000); // three batches of alerts plus the failed chunk's retry (Pub/Sub backoff from 5 s)

  it("the job can't be staged: the answer says so and the alert keeps 'Sending' for the sweeper (L1)", async () => {
    const spy = vi
      .spyOn(emergencyHandoff, "publish")
      .mockRejectedValue(new Error("pubsub unavailable"));
    try {
      const b = await safety.sendEmergencyBroadcast(alert(await soonSession(w, 60)), {
        authData: w.owner,
      });
      expect(b.restQueued).toBe(false);
      expect(spy).toHaveBeenCalledTimes(3);
      expect(b.handedOff).toBe(0);
      expect(b.notifiedAt).toBeNull();
      expect(b.handoffCompletedAt).toBeNull();
      // Asked for, so the sweeper finds it even though no job was staged.
      expect(b.handoffRequestedAt).not.toBeNull();
    } finally {
      spy.mockRestore();
    }
  }, 60_000);

  it("closing the alert stops the rest of the hand-off (L2)", async () => {
    const through = intentsPort.emit;
    let calls = 0;
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    const spy = vi.spyOn(intentsPort, "emit").mockImplementation(async (r, o) => {
      calls += 1;
      if (calls === 2) await held; // the job's second chunk waits until the alert is closed
      return through(r, o);
    });
    try {
      const b = await safety.sendEmergencyBroadcast(alert(await soonSession(w, 75)), {
        authData: w.owner,
      });
      await vi.waitFor(() => expect(calls).toBe(2), { timeout: 240_000, interval: 100 });
      // The first chunk is confirmed, so the alert is live and can be closed.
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
          ).toBe(handedOffAfter(2)),
        { timeout: 150_000, interval: 200 },
      );
      await new Promise((r) => setTimeout(r, 3_000));
      const now = await safety.emergencyBroadcast({ id: b.id }, { authData: w.owner });
      expect(now.handedOff).toBe(handedOffAfter(2));
      expect(now.handoffCompletedAt).toBeNull();
      expect((await delivered(b.id)).alerts).toBe(handedOffAfter(2));
      expect(calls).toBe(2);
    } finally {
      release();
      spy.mockRestore();
    }
    // About 119 s on an idle box (ACA-2186): the earlier tests' alerts are still being delivered one at
    // a time when this one starts, so the waits leave room for a loaded shard run, not a stall.
  }, 480_000);
});
