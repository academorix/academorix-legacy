import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { safety } from "~encore/clients";

import { idem } from "../../lib/testing";
import { soonSession } from "../../academy/scheduling/test-world";
import { getOrm as notificationsOrm } from "../../platform/notifications/orm";
import { INTENTS_PER_HANDOFF, intentsPort } from "./core";
import { careWorld, type CareWorld } from "./test-world";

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
  it("1,200 guardians get exactly 1,200 alerts", async () => {
    const b = await safety.sendEmergencyBroadcast(alert(await soonSession(w, 30)), {
      authData: w.owner,
    });
    const n = b.recipients.length;
    expect(n).toBeGreaterThan(GUARDIANS);
    expect(await delivered(b.id)).toEqual({ alerts: n, people: n, ours: GUARDIANS });
  }, 120_000);

  it("the third chunk fails: the call fails; the retry ends at exactly one alert each", async () => {
    const req = alert(await soonSession(w, 45));
    const through = intentsPort.emit;
    let calls = 0;
    const spy = vi.spyOn(intentsPort, "emit").mockImplementation(async (r) => {
      calls += 1;
      if (calls === 3) throw new Error("notifications unavailable");
      return through(r);
    });
    try {
      const e = await safety.sendEmergencyBroadcast(req, { authData: w.owner }).then(
        () => null,
        (x: unknown) => x,
      );
      expect(e).toMatchObject({ code: "unavailable" });
    } finally {
      spy.mockRestore();
    }
    expect(calls).toBe(3);
    const b = await safety.sendEmergencyBroadcast(req, { authData: w.owner });
    const n = b.recipients.length;
    expect(n).toBeGreaterThan(2 * INTENTS_PER_HANDOFF);
    expect(await delivered(b.id)).toEqual({ alerts: n, people: n, ours: GUARDIANS });
  }, 120_000);
});
