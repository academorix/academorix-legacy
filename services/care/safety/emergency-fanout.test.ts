import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { safety } from "~encore/clients";

import { authAs, grant, idem } from "../../lib/testing";
import { soonSession } from "../../academy/scheduling/test-world";
import { getOrm as notificationsOrm } from "../../platform/notifications/orm";
import { INTENTS_PER_HANDOFF, intentsPort } from "./core";
import { careWorld, code, type CareWorld } from "./test-world";

/*
 * An emergency alert reaches EVERY recipient, however many: the safety hand-off goes to
 * notifications in chunks of 500 (notifications used to cut a request at 500 and answer 200).
 * A failure in a later chunk fails the call; the retry with the same key re-sends from the start
 * and the per-recipient dedupe keys keep it at exactly one alert each.
 */

const GUARDIANS = 1_200;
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
}, 120_000);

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
  it("1,200 guardians get exactly 1,200 alerts: the first 500 at once, the rest by the job", async () => {
    const b = await safety.sendEmergencyBroadcast(alert(await soonSession(w, 30)), {
      authData: w.owner,
    });
    const n = b.recipients.length;
    expect(n).toBeGreaterThan(GUARDIANS);
    // The request answers after the first chunk: live, still sending.
    expect(b.notifiedAt).not.toBeNull();
    expect(b.handedOff).toBe(INTENTS_PER_HANDOFF);
    expect(b.handoffCompletedAt).toBeNull();
    await vi.waitFor(
      async () => expect(await delivered(b.id)).toEqual({ alerts: n, people: n, ours: GUARDIANS }),
      { timeout: 60_000, interval: 500 },
    );
    await vi.waitFor(
      async () =>
        expect(
          (await safety.emergencyBroadcast({ id: b.id }, { authData: w.owner })).handoffCompletedAt,
        ).not.toBeNull(),
      { timeout: 20_000, interval: 500 },
    );
  }, 120_000);

  it("the third chunk fails: the alert stays live, the job retries, and a retry with the same key still ends at one each", async () => {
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
      // While the job is failing or retrying, families who got it can see and acknowledge it.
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
      // The retry of the send (same key) is a replay that pushes the rest too.
      const again = await safety.sendEmergencyBroadcast(req, { authData: w.owner });
      expect(again.id).toBe(b.id);
      await vi.waitFor(
        async () =>
          expect(await delivered(b.id)).toEqual({ alerts: n, people: n, ours: GUARDIANS }),
        { timeout: 90_000, interval: 1_000 },
      );
      expect(calls).toBeGreaterThanOrEqual(3);
    } finally {
      spy.mockRestore();
    }
  }, 150_000);
});
