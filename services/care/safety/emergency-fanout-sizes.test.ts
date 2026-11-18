import { fromPublicId, toPublicId, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { safety } from "~encore/clients";

import { idem } from "../../lib/testing";
import { soonSession } from "../../academy/scheduling/test-world";
import { getOrm as notificationsOrm } from "../../platform/notifications/orm";
import { INTENTS_FIRST_CHUNK, INTENTS_PER_HANDOFF, intentsPort } from "./core";
import { RecipientRow } from "./entities";
import { getOrm } from "./orm";
import { careWorld, type CareWorld } from "./test-world";

/*
 * An emergency alert must reach EVERY recipient at any audience size, and the coach's send must
 * answer quickly: the request hands off a first chunk of INTENTS_FIRST_CHUNK (50) itself, the
 * hand-off job does the rest in chunks of INTENTS_PER_HANDOFF (500). The sizes straddle both
 * chunk edges: 1, 49, 50, 51 and 501 guardians of one child.
 *
 * The fixture is fixed: the guardians' ids come from their position, so two runs name the same
 * people. For each size the test pins that
 *   - the recipient set is the fixture's guardians plus the world's own few links, no duplicates;
 *   - the intents handed to notifications, taken in call order, are exactly the recipients in the
 *     stored order (user id ascending), each once, with the dedupe key of today (alert, recipient):
 *     the same ids, the same order and the same dedupe as before the first chunk got smaller;
 *   - the chunk sizes are 50 first, then 500 at a time;
 *   - notifications holds one alert per recipient, and the hand-off completes;
 *   - the send answers in under 60 s (measured, logged with the time to the last recipient).
 */

// The edges of the first chunk (49, 50, 51) and one audience past the job's chunk of 500 (501); 499, 500 and 5,000 added
// minutes each (notifications delivers a recipient at a time) and the 1,200-guardian case in emergency-fanout.test.ts
// already covers the job's later chunks.
const SIZES = [1, 49, 50, 51, 501];

/** The i-th fixture guardian: a fixed user id (not random), so two runs name the same people. */
const guardianId = (i: number) =>
  toPublicId("user", `00000000-0000-4000-8000-${(i + 1).toString(16).padStart(12, "0")}`);

const alertFor = (eventId: string) => ({
  idempotencyKey: idem(),
  kind: "lightning",
  title: "Lightning — pitch closed",
  message: "Lightning nearby. Training is paused; athletes are inside the clubhouse.",
  eventIds: [eventId],
  cancelSessions: false,
});

describe.each(SIZES)("an emergency alert to %i guardians of one child", (size) => {
  let w: CareWorld;
  const fixture = Array.from({ length: size }, (_, i) => guardianId(i));

  beforeAll(async () => {
    w = await careWorld(`fanout-size-${size}`);
    await safety.syncAthlete(
      {
        athleteId: w.u10.athletes[0]!,
        scopePath: w.u10.path,
        firstName: "Adam",
        lastName: "Haddad",
        dateOfBirth: `${new Date().getUTCFullYear() - 9}-01-15`,
        athleteUserId: null,
        guardians: fixture.map((userId, i) => ({
          userId,
          name: `Guardian ${i}`,
          isPrimary: i === 0,
        })),
        teams: [{ teamId: w.u10.id, teamName: "U10 Boys", teamPath: w.u10.path }],
      },
      { authData: w.owner },
    );
  }, 300_000);

  /** The people who hold one `emergency_alert` of this broadcast (one entry per stored alert). */
  async function alerted(broadcastId: string) {
    const rows = await withTenant(await notificationsOrm(), { tenantID: w.tenantId }, (em) =>
      em.execute<{ recipient: string }[]>(
        `SELECT recipient_user_id::text AS recipient FROM notifications
          WHERE kind = 'emergency_alert' AND data->>'broadcastId' = ?`,
        [broadcastId],
      ),
    );
    return rows.map((r) => r.recipient);
  }

  it("reaches every recipient once, in the stored order, after a first chunk of 50", async () => {
    const handedChunks: string[][] = [];
    const through = intentsPort.emit;
    const spy = vi.spyOn(intentsPort, "emit").mockImplementation(async (r, o) => {
      handedChunks.push(r.intents.map((i) => i.dedupeKey));
      return through(r, o);
    });
    try {
      const startedAt = Date.now();
      const b = await safety.sendEmergencyBroadcast(alertFor(await soonSession(w, 30)), {
        authData: w.owner,
      });
      const sendMs = Date.now() - startedAt;
      const ids = b.recipients.map((r) => r.userId);

      // The recipient set: no duplicates, every fixture guardian, a few of the world's own links.
      expect(new Set(ids).size).toBe(ids.length);
      const have = new Set(ids);
      expect(fixture.filter((g) => !have.has(g))).toEqual([]);
      expect(ids.filter((id) => !fixture.includes(id)).length).toBeLessThan(25);

      // The request handed off the first chunk itself: 50 (or all of them when fewer).
      expect(b.handedOff).toBe(Math.min(ids.length, INTENTS_FIRST_CHUNK));
      // Measured on this box at load 10 to 30: 17 to 20 s for the first 50 (about 0.35 s a recipient), where a first
      // chunk of 500 took 75 to 100 s and more. The bound is a loaded box's room, well under the old wait.
      expect(sendMs).toBeLessThan(60_000);

      // Every recipient holds one alert; the job finishes the rest.
      const expected = ids.map((id) => fromPublicId("user", id)).sort();
      await vi.waitFor(async () => expect((await alerted(b.id)).sort()).toEqual(expected), {
        timeout: size >= 5_000 ? 1_500_000 : 300_000,
        interval: 1_000,
      });
      const lastMs = Date.now() - startedAt;
      await vi.waitFor(
        async () =>
          expect(
            (await safety.emergencyBroadcast({ id: b.id }, { authData: w.owner }))
              .handoffCompletedAt,
          ).not.toBeNull(),
        { timeout: 120_000, interval: 500 },
      );
      expect((await safety.emergencyBroadcast({ id: b.id }, { authData: w.owner })).handedOff).toBe(
        ids.length,
      );

      // The same ids, the same order, the same dedupe as one pass over the stored recipients.
      const stored = await withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
        em.find(RecipientRow, { broadcastId: b.id as never }, { orderBy: { userId: "asc" } }),
      );
      const wanted = stored.map((r) => `emergency_alert:${b.id}:${r.userId as string}`);
      expect(handedChunks.flat()).toEqual(wanted);
      // The chunk sizes: 50 first, then 500 at a time.
      const sizes = handedChunks.map((c) => c.length);
      const rest = wanted.length - Math.min(wanted.length, INTENTS_FIRST_CHUNK);
      expect(sizes).toEqual([
        Math.min(wanted.length, INTENTS_FIRST_CHUNK),
        ...Array.from({ length: Math.ceil(rest / INTENTS_PER_HANDOFF) }, (_, i) =>
          Math.min(INTENTS_PER_HANDOFF, rest - i * INTENTS_PER_HANDOFF),
        ),
      ]);
      // The timings of the run, for the report (size, recipients, send, last recipient).
      console.info(
        JSON.stringify({ emergencyFanoutTiming: { size, recipients: ids.length, sendMs, lastMs } }),
      );
    } finally {
      spy.mockRestore();
    }
  }, 1_800_000);
});
