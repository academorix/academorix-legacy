import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { safety } from "~encore/clients";

import { authAs, grant, idem } from "#lib/testing";
import { soonSession } from "../../../../../../operations/scheduling/src/__tests__/test-world";
import { getOrm as notificationsOrm } from "../../../../../../../platform/notifications/src/database/orm";
import { emitIntentsOrThrow, intentsPort } from "../../read_model/services/core.service";
import {
  chunksFor,
  HANDOFF_CHUNK,
  handedOffAfter,
  handoffHooks,
  runHandOff,
} from "../listeners/emergency-handoff.listener";
import { sweepTenant } from "../actions/emergency-sweeper.action";
import { emergencyHandoff } from "../../../infra/topics";
import { RecipientRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { careWorld, settled, type CareWorld } from "../../../__tests__/test-world";
import { emergencyAlertIntents } from "@academorix/domain";

/*
 * The emergency hand-off runs in a job, and the sweeper finishes a send that was interrupted (ACA-2190):
 * after a crash in the middle the unsent remainder is retried by itself, every recipient gets exactly
 * one alert, and the recipients already handed off see it while the rest are still waiting. A re-send
 * (Send again, or the same key after an error) never notifies anybody twice, not even while the first
 * job is still running. A crash is simulated the way it looks from outside: a few chunks confirmed, one
 * more emitted but never confirmed, the attempt's lease left behind with an old heartbeat.
 */

afterEach(() => {
  vi.restoreAllMocks();
  handoffHooks.afterEmit = async () => {};
});

/** One child with `n` guardians: the alert's audience, without `n` rosters. */
async function worldWithGuardians(label: string, n: number) {
  const w = await careWorld(label);
  const guardians = Array.from({ length: n }, () => newPublicId("user"));
  await safety.syncAthlete(
    {
      athleteId: w.u10.athletes[0]!,
      scopePath: w.u10.path,
      firstName: "Adam",
      lastName: "Haddad",
      dateOfBirth: `${new Date().getUTCFullYear() - 9}-01-15`,
      athleteUserId: null,
      guardians: guardians.map((userId, i) => ({
        userId,
        name: `Guardian ${i}`,
        isPrimary: i === 0,
      })),
      teams: [{ teamId: w.u10.id, teamName: "U10 Boys", teamPath: w.u10.path }],
    },
    { authData: w.owner },
  );
  return { w, guardians };
}

const alert = (eventId: string, title: string) => ({
  idempotencyKey: idem(),
  kind: "lightning",
  title,
  message: "Lightning nearby. Training is paused; athletes are inside the clubhouse.",
  eventIds: [eventId],
  cancelSessions: false,
});

/** Alerts delivered for one broadcast: in all, and to how many distinct people. */
async function delivered(w: CareWorld, broadcastId: string) {
  const [r] = await withTenant(await notificationsOrm(), { tenantID: w.tenantId }, (em) =>
    em.execute<{ n: string; people: string }[]>(
      `SELECT count(*)::text AS n, count(DISTINCT recipient_user_id)::text AS people
         FROM notifications WHERE kind = 'emergency_alert' AND data->>'broadcastId' = ?`,
      [broadcastId],
    ),
  );
  return { alerts: Number(r!.n), people: Number(r!.people) };
}

const recipientsOf = async (w: CareWorld, broadcastId: string) =>
  withTenant(await getOrm(), w.owner, (em) =>
    em.find(RecipientRow, { broadcastId: broadcastId as never }, { orderBy: { userId: "asc" } }),
  );

/**
 * Send with the job unable to be staged (nothing runs by itself), then drive the hand-off by hand:
 * `confirmedChunks` chunks confirmed, the next chunk emitted but not confirmed, and the attempt's
 * lease left behind, old: a process that died in the middle of a chunk.
 */
async function crashedMidway(
  w: CareWorld,
  title: string,
  minutes: number,
  confirmedChunks: number,
) {
  const publish = vi.spyOn(emergencyHandoff, "publish").mockRejectedValue(new Error("down"));
  const b = await safety.sendEmergencyBroadcast(alert(await soonSession(w, minutes), title), {
    authData: w.owner,
  });
  publish.mockRestore();
  // The request answered at once: sending to everyone, nobody reached yet.
  expect(b.restQueued).toBe(false);
  expect(b.notifiedAt).toBeNull();
  expect(b.handedOff).toBe(0);
  expect(b.handoffRequestedAt).not.toBeNull();
  expect(b.handoffCompletedAt).toBeNull();

  const a = authAs({ tenantID: w.tenantId, name: "Emergency alert" });
  const half = await runHandOff(a as never, b.id, confirmedChunks);
  expect(half).toMatchObject({ first: true, complete: false });
  const rs = await recipientsOf(w, b.id);
  const reached = rs.filter((r) => r.notifiedAt);
  // The first chunk of a fresh alert is the platform's (default 50), the rest HANDOFF_CHUNK.
  expect(reached).toHaveLength(handedOffAfter(confirmedChunks));
  // The next chunk went out and the process died before confirming it.
  const next = rs.filter((r) => !r.notifiedAt).slice(0, HANDOFF_CHUNK);
  await emitIntentsOrThrow(
    emergencyAlertIntents({
      broadcastId: b.id,
      title: b.title,
      message: b.message,
      recipientUserIds: next.map((r) => r.userId as string),
      at: b.sentAt,
    }),
    a as never,
  );
  await withTenant(await getOrm(), a, (em) =>
    em.execute(
      `UPDATE emergency_broadcasts
          SET handoff_running = 1, handoff_lease = gen_random_uuid(),
              handoff_started_at = now() - interval '10 minutes'
        WHERE id = ?`,
      [fromPublicId("emergencyBroadcast", b.id)],
    ),
  );
  return {
    b,
    reached: reached.map((r) => r.userId as string),
    waiting: rs.length - reached.length,
  };
}

describe.each([
  { label: "sweep200", guardians: 200, chunks: 3, timeout: 240_000 },
  { label: "sweep1200", guardians: 1_200, chunks: 20, timeout: 600_000 },
])(
  "a send to $guardians guardians that crashes in the middle",
  ({ label, guardians, chunks, timeout }) => {
    let w: CareWorld;
    let ids: string[];
    beforeAll(async () => {
      ({ w, guardians: ids } = await worldWithGuardians(label, guardians));
      // Linking a guardian is about eight statements: the set-up's real length, not a stall.
    }, 600_000);

    it(
      "the sweeper hands off the rest by itself, once per recipient; reached families see it meanwhile",
      async () => {
        const { b, reached, waiting } = await crashedMidway(w, `Crash ${guardians}`, 30, chunks);
        expect(waiting).toBeGreaterThan(0);

        // Item 4: a recipient that was handed off sees the alert, one still waiting doesn't.
        const seen = async (userId: string) =>
          (
            await safety.myEmergencyAlerts({
              authData: authAs({
                tenantID: w.tenantId,
                userID: userId,
                grants: [grant("guardian", w.rootPath)],
              }),
            })
          ).alerts.map((x) => x.id);
        const first = ids.find((u) => reached.includes(u))!;
        const last = ids.find((u) => !reached.includes(u))!;
        expect(await seen(first)).toContain(b.id);
        expect(await seen(last)).not.toContain(b.id);
        const mid = await safety.emergencyBroadcast({ id: b.id }, { authData: w.owner });
        expect(mid.notifiedAt).not.toBeNull();
        expect(mid.handedOff).toBe(handedOffAfter(chunks));
        expect(mid.handoffCompletedAt).toBeNull();

        // The lease is old and the alert idle: the sweeper stages the job again; nobody does anything else.
        const swept = await sweepTenant(w.tenantId, { graceMs: 0, onlyIds: [b.id] });
        expect(swept).toEqual({ resumed: 1, gaveUp: 0 });
        const done = await settled(w, b.id, timeout - 30_000);
        expect(done.handedOff).toBe(done.recipients.length);
        // Exactly one alert for everybody, including the chunk that was emitted and never confirmed.
        expect(await delivered(w, b.id)).toEqual({
          alerts: done.recipients.length,
          people: done.recipients.length,
        });
        expect(await seen(last)).toContain(b.id);
        // Nothing left to sweep.
        expect(await sweepTenant(w.tenantId, { graceMs: 0, onlyIds: [b.id] })).toEqual({
          resumed: 0,
          gaveUp: 0,
        });
      },
      timeout,
    );
  },
);

describe("a re-send never notifies a family twice", () => {
  let w: CareWorld;
  let n: number;
  beforeAll(async () => {
    ({ w } = await worldWithGuardians("sweepagain", 200));
  }, 600_000);

  it("'Send again' and the same key again while the first job is still running: nobody is notified twice", async () => {
    const through = intentsPort.emit;
    const emitted: number[] = [];
    vi.spyOn(intentsPort, "emit").mockImplementation(async (r, o) => {
      emitted.push(r.intents.length);
      return through(r, o);
    });
    // The first attempt stops after its first chunk went out (before it is confirmed) and waits.
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    let held = false;
    handoffHooks.afterEmit = async () => {
      if (held) return;
      held = true;
      await gate;
    };
    const req = alert(await soonSession(w, 45), "Again while running");
    try {
      const b = await safety.sendEmergencyBroadcast(req, { authData: w.owner });
      n = b.recipients.length;
      await vi.waitFor(() => expect(emitted).toHaveLength(1), { timeout: 60_000, interval: 50 });
      // While the job is mid-chunk: Send again (twice) and the same key again answer at once.
      const again = await safety.resendEmergencyBroadcast(
        { idempotencyKey: idem(), id: b.id },
        { authData: w.owner },
      );
      expect(again.handoffCompletedAt).toBeNull();
      await safety.resendEmergencyBroadcast(
        { idempotencyKey: idem(), id: b.id },
        { authData: w.owner },
      );
      const replay = await safety.sendEmergencyBroadcast(req, { authData: w.owner });
      expect(replay.id).toBe(b.id);
      // Their jobs find the first attempt alive and send nothing: no chunk beyond the first yet.
      await new Promise((r) => setTimeout(r, 3_000));
      expect(emitted).toHaveLength(1);
      release();
      const done = await settled(w, b.id);
      expect(await delivered(w, b.id)).toEqual({ alerts: n, people: n });
      // One emit per chunk, no chunk twice: the later attempts never sent anything.
      expect(emitted).toHaveLength(chunksFor(n));
      expect(emitted.reduce((a, c) => a + c, 0)).toBe(done.recipients.length);
    } finally {
      release();
    }
  }, 300_000);

  it("a re-send after the hand-off finished (or an error) sends nobody anything again", async () => {
    const b = await safety.sendEmergencyBroadcast(alert(await soonSession(w, 60), "Again after"), {
      authData: w.owner,
    });
    const done = await settled(w, b.id);
    const before = await delivered(w, b.id);
    expect(before.alerts).toBe(done.recipients.length);
    const again = await safety.resendEmergencyBroadcast(
      { idempotencyKey: idem(), id: b.id },
      { authData: w.owner },
    );
    expect(again.restQueued).toBe(true);
    await new Promise((r) => setTimeout(r, 2_000));
    expect(await delivered(w, b.id)).toEqual(before);
  }, 300_000);
});

describe("the sweeper gives up", () => {
  let w: CareWorld;
  beforeAll(async () => {
    ({ w } = await worldWithGuardians("sweepgiveup", 30));
  }, 300_000);

  it("after repeated idle sweeps: the alert reads not sent, Send again starts afresh and delivers", async () => {
    const through = intentsPort.emit;
    const title = "Gives up";
    const spy = vi.spyOn(intentsPort, "emit").mockImplementation(async (r, o) => {
      if (r.intents[0]?.title === title) throw new Error("notifications unavailable");
      return through(r, o);
    });
    const b = await safety.sendEmergencyBroadcast(alert(await soonSession(w, 75), title), {
      authData: w.owner,
    });
    expect(b.notifiedAt).toBeNull();
    expect(b.handoffGaveUpAt).toBeNull();
    // The job fails and the sweeper, with no allowance for idle sweeps, gives up; one give-up only.
    let gaveUp = 0;
    await vi.waitFor(
      async () => {
        gaveUp += (await sweepTenant(w.tenantId, { graceMs: 0, maxIdleSweeps: 0, onlyIds: [b.id] }))
          .gaveUp;
        expect(
          (await safety.emergencyBroadcast({ id: b.id }, { authData: w.owner })).handoffGaveUpAt,
        ).not.toBeNull();
      },
      { timeout: 90_000, interval: 500 },
    );
    expect(gaveUp).toBe(1);
    expect(
      await sweepTenant(w.tenantId, { graceMs: 0, maxIdleSweeps: 0, onlyIds: [b.id] }),
    ).toEqual({
      resumed: 0,
      gaveUp: 0,
    });
    spy.mockRestore();
    const sent = await safety.resendEmergencyBroadcast(
      { idempotencyKey: idem(), id: b.id },
      { authData: w.owner },
    );
    expect(sent.handoffGaveUpAt).toBeNull();
    const done = await settled(w, b.id);
    expect(await delivered(w, b.id)).toEqual({
      alerts: done.recipients.length,
      people: done.recipients.length,
    });
  }, 300_000);
});
