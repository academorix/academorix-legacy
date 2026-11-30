import { fromPublicId, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { iam, notifications, safety, scheduling } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { forgetIdempotency, idempotencyActor } from "#lib/idempotency";
import { authAs, grant, idem } from "#lib/testing";
import { soonSession } from "../../../../academorix/scheduling/src/__tests__/test-world";
import { idempotencyStore } from "../infra/cache";
import { emitIntentsOrThrow, intentsPort } from "../modules/read_model/services/core.service";
import {
  cancelAfterAlert,
  runCancelIfDue,
} from "../modules/emergency/services/emergency-cancel.service";
import {
  chunksFor,
  handoffHooks,
  onEmergencyHandoff,
} from "../modules/emergency/listeners/emergency-handoff.listener";
import { emergencyHandoff } from "../infra/topics";
import { BroadcastRow } from "../database/entities/entities";
import { getOrm } from "../database/orm";
import { sweepTenant } from "../modules/emergency/actions/emergency-sweeper.action";
import { careWorld, code, settled, type CareWorld } from "./test-world";

/*
 * An emergency alert whose hand-off never got anyone told (the sweeper gave up on it) is "Not sent":
 * staff see it (with Send again / Discard), coaches and families never do, it has no roll-call, it
 * can't be acknowledged or closed, and the audit says it wasn't sent. "Send again" delivers it once
 * per recipient and makes it visible; "Discard" closes it for good. A retry of the send with the same
 * key finds the stored broadcast even when the idempotency record is gone. The hand-off runs in a job
 * after the request answers (ACA-2190), so tests wait for it with `settled`.
 */

let w: CareWorld;
let B: CareWorld;
beforeAll(async () => {
  w = await careWorld("unsent");
  B = await careWorld("unsentb");
});

const alert = (eventId: string, title: string) => ({
  idempotencyKey: idem(),
  kind: "security",
  title,
  message: "The main gate is closed for now. Everyone stays inside until staff say so.",
  eventIds: [eventId],
  cancelSessions: false,
});

/**
 * Send once with the job lost (nothing is staged, as after a crash before the publish): the request
 * answers at once ("Sending", nobody reached), no attempt ever runs, and the sweeper (no allowance
 * for idle sweeps) gives up on the idle alert: it is "Not sent". Nothing keeps retrying in the
 * background, so the tests that follow control every attempt themselves.
 */
async function sendFailing(req: ReturnType<typeof alert>, as: AuthData = w.owner) {
  const lost = vi.spyOn(emergencyHandoff, "publish").mockResolvedValue("" as never);
  try {
    const sent = await safety.sendEmergencyBroadcast(req, { authData: as });
    expect(sent).toMatchObject({ notifiedAt: null, handedOff: 0, handoffGaveUpAt: null });
    expect(sent.handoffRequestedAt).not.toBeNull();
    expect(
      await sweepTenant(w.tenantId, { graceMs: 0, maxIdleSweeps: 0, onlyIds: [sent.id] }),
    ).toEqual({
      resumed: 0,
      gaveUp: 1,
    });
  } finally {
    lost.mockRestore();
  }
  const list = await safety.emergencyBroadcasts({ authData: w.owner });
  const b = list.broadcasts.find((x) => x.title === req.title);
  expect(b).toBeDefined();
  expect(b!.handoffGaveUpAt).not.toBeNull();
  return b!;
}

/** iam answering the job with the sender's grants (test-world members live in AuthData only). */
const senderGrants = (who: AuthData) =>
  vi.spyOn(iam, "resolve").mockResolvedValue({
    grants: who.grants,
    grantedPaths: who.grantedPaths,
    version: 1,
  } as never);

const fields = (e: unknown) =>
  (e as { details?: { fields?: { field: string; message: string }[] } }).details?.fields ?? [];

const guardianAlerts = async (id: string) =>
  (await notifications.notifications({}, { authData: w.guardian })).items.filter(
    (n) => n.kind === "emergency_alert" && n.data.broadcastId === id,
  );

const broadcastsTitled = async (title: string) =>
  withTenant(await getOrm(), w.owner, (em) => em.count(BroadcastRow, { title }));

describe("an alert that was stored but not sent", () => {
  it("is 'Not sent' for staff, invisible to coaches and families, with no roll-call", async () => {
    const eventId = await soonSession(w, 30);
    const b = await sendFailing(alert(eventId, "Gate closed — unsent"));
    expect(b).toMatchObject({ notifiedAt: null, discardedAt: null, closedAt: null });
    expect(b.handoffGaveUpAt).not.toBeNull();
    expect(b.rollCall).toMatchObject({ total: 0, acknowledged: 0 });
    expect(b.recipients.length).toBeGreaterThan(0);

    // Families: no alert in their list, no open-alert count, nothing to acknowledge.
    expect(
      (await safety.myEmergencyAlerts({ authData: w.guardian })).alerts.map((x) => x.id),
    ).not.toContain(b.id);
    expect((await safety.familySafety({ authData: w.guardian })).openAlerts).toBe(0);
    expect(
      await code(
        safety.acknowledgeEmergency(
          { idempotencyKey: idem(), broadcastId: b.id, status: "safe" },
          { authData: w.guardian },
        ),
      ),
    ).toBe("not_found");
    expect(await guardianAlerts(b.id)).toEqual([]);
    // Coaches: not an active alert on the session, and not readable.
    const s = await safety.sessionSafety({ eventId }, { authData: w.headCoach });
    expect(s.activeAlerts.map((x) => x.id)).not.toContain(b.id);
    // Staff: readable, but it can't be closed as if it went out.
    expect(
      (await safety.emergencyBroadcast({ id: b.id }, { authData: w.owner })).notifiedAt,
    ).toBeNull();
    expect(
      await code(
        safety.closeEmergencyBroadcast({ idempotencyKey: idem(), id: b.id }, { authData: w.owner }),
      ),
    ).toBe("failed_precondition");
  });

  it("'Send again' delivers it once per recipient and makes it visible", async () => {
    const eventId = await soonSession(w, 40);
    const b = await sendFailing(alert(eventId, "Gate closed — send again"));
    const sent = await safety.resendEmergencyBroadcast(
      { idempotencyKey: idem(), id: b.id },
      { authData: w.owner },
    );
    // Send again clears the give-up and asks afresh; the job delivers.
    expect(sent.handoffGaveUpAt).toBeNull();
    const done = await settled(w, b.id);
    expect(done.notifiedAt).not.toBeNull();
    expect(done.rollCall.total).toBe(b.recipients.length);
    // A second press sends nobody anything twice.
    await safety.resendEmergencyBroadcast(
      { idempotencyKey: idem(), id: b.id },
      { authData: w.owner },
    );
    await new Promise((r) => setTimeout(r, 1_500));
    expect(await guardianAlerts(b.id)).toHaveLength(1);
    expect(
      (await safety.myEmergencyAlerts({ authData: w.guardian })).alerts.map((x) => x.id),
    ).toContain(b.id);
    const s = await safety.sessionSafety({ eventId }, { authData: w.headCoach });
    expect(s.activeAlerts.map((x) => x.id)).toContain(b.id);
    // Once sent it can't be discarded, only closed.
    expect(
      await code(
        safety.discardEmergencyBroadcast(
          { idempotencyKey: idem(), id: b.id },
          { authData: w.owner },
        ),
      ),
    ).toBe("failed_precondition");
    await safety.closeEmergencyBroadcast(
      { idempotencyKey: idem(), id: b.id },
      { authData: w.owner },
    );
  });

  it("'Discard' closes it for good: it never reaches families and can't be sent again", async () => {
    const eventId = await soonSession(w, 50);
    const b = await sendFailing(alert(eventId, "Gate closed — discard"));
    const d = await safety.discardEmergencyBroadcast(
      { idempotencyKey: idem(), id: b.id },
      { authData: w.owner },
    );
    expect(d.discardedAt).not.toBeNull();
    expect(d.closedAt).not.toBeNull();
    expect(d.notifiedAt).toBeNull();
    expect(
      await code(
        safety.resendEmergencyBroadcast(
          { idempotencyKey: idem(), id: b.id },
          { authData: w.owner },
        ),
      ),
    ).toBe("failed_precondition");
    expect(
      (await safety.myEmergencyAlerts({ authData: w.guardian })).alerts.map((x) => x.id),
    ).not.toContain(b.id);
    expect(await guardianAlerts(b.id)).toEqual([]);
    // Only people who may send alerts may discard one.
    expect(
      await code(
        safety.discardEmergencyBroadcast(
          { idempotencyKey: idem(), id: b.id },
          { authData: w.headCoach },
        ),
      ),
    ).toBe("permission_denied");
  });

  it("a retry with the same key after the idempotency record is gone finds the same broadcast", async () => {
    const eventId = await soonSession(w, 60);
    const req = alert(eventId, "Gate closed — lost record");
    const b = await sendFailing(req);
    await forgetIdempotency(idempotencyStore, {
      tenant: w.tenantId,
      actor: idempotencyActor(w.owner),
      op: "sendEmergencyBroadcast",
      key: req.idempotencyKey,
    });
    const again = await safety.sendEmergencyBroadcast(req, { authData: w.owner });
    expect(again.id).toBe(b.id);
    expect((await settled(w, b.id)).notifiedAt).not.toBeNull();
    expect(await broadcastsTitled(req.title)).toBe(1);
    expect(await guardianAlerts(b.id)).toHaveLength(1);
  });

  it("a read-only academy still sends, and it is marked sent", async () => {
    const eventId = await soonSession(w, 70);
    const b = await safety.sendEmergencyBroadcast(alert(eventId, "Gate closed — read-only"), {
      authData: { ...w.owner, tenantReadOnly: true },
    });
    expect((await settled(w, b.id)).notifiedAt).not.toBeNull();
    expect(await guardianAlerts(b.id)).toHaveLength(1);
  });
});

describe("tenant isolation of Send again and Discard", () => {
  it("tenant B can't send again or discard tenant A's unsent alert", async () => {
    const eventId = await soonSession(w, 80);
    const b = await sendFailing(alert(eventId, "Gate closed — isolation"));
    for (const call of [safety.resendEmergencyBroadcast, safety.discardEmergencyBroadcast])
      expect(await code(call({ idempotencyKey: idem(), id: b.id }, { authData: B.owner }))).toBe(
        "not_found",
      );
    const still = await safety.emergencyBroadcast({ id: b.id }, { authData: w.owner });
    expect(still).toMatchObject({ notifiedAt: null, discardedAt: null, closedAt: null });
    expect(await guardianAlerts(b.id)).toEqual([]);
  });
});

describe("the hand-off and Discard never cross (review B2)", () => {
  it("Discard is refused while a hand-off attempt is running, and once anyone was told", async () => {
    const eventId = await soonSession(w, 90);
    const req = alert(eventId, "Gate closed — in flight");
    const through = intentsPort.emit;
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const spy = vi.spyOn(intentsPort, "emit").mockImplementation(async (r, o) => {
      if (r.intents[0]?.title === req.title) await gate;
      return through(r, o);
    });
    try {
      // The request answers at once; the job claims the alert and waits inside its first chunk.
      const sent = await safety.sendEmergencyBroadcast(req, { authData: w.owner });
      const id = sent.id;
      await vi.waitFor(
        async () => {
          const [row] = await withTenant(await getOrm(), w.owner, (em) =>
            em.execute<{ running: number }[]>(
              "SELECT handoff_running AS running FROM emergency_broadcasts WHERE id = ?",
              [fromPublicId("emergencyBroadcast", id)],
            ),
          );
          expect(row!.running).toBe(1);
        },
        { timeout: 30_000, interval: 100 },
      );
      const e = await safety
        .discardEmergencyBroadcast({ idempotencyKey: idem(), id }, { authData: w.owner })
        .then(
          () => null,
          (x: unknown) => x,
        );
      expect(fields(e)).toContainEqual({ field: "code", message: "safety_alert_sending" });
      release();
      const b = await settled(w, id);
      expect(b.discardedAt).toBeNull();
      expect(b.notifiedAt).not.toBeNull();
      const e2 = await safety
        .discardEmergencyBroadcast({ idempotencyKey: idem(), id }, { authData: w.owner })
        .then(
          () => null,
          (x: unknown) => x,
        );
      expect(fields(e2)).toContainEqual({ field: "code", message: "safety_alert_was_sent" });
    } finally {
      release();
      spy.mockRestore();
    }
  });

  it("a discarded alert is never handed off, even by a job staged before the discard", async () => {
    const eventId = await soonSession(w, 100);
    const b = await sendFailing(alert(eventId, "Gate closed — discarded job"));
    await safety.discardEmergencyBroadcast(
      { idempotencyKey: idem(), id: b.id },
      { authData: w.owner },
    );
    await onEmergencyHandoff({
      version: 1,
      dedupeKey: `emergency-handoff:${b.id}`,
      tenantId: w.tenantId,
      broadcastId: b.id,
      occurredAt: new Date().toISOString(),
    });
    expect(await guardianAlerts(b.id)).toEqual([]);
    const now = await safety.emergencyBroadcast({ id: b.id }, { authData: w.owner });
    expect(now).toMatchObject({ notifiedAt: null, handedOff: 0 });
  });
});

describe("a hand-off that fails part-way (review B3)", () => {
  it("anyone told makes the alert live: never 'Not sent', never discardable, and the rest follow", async () => {
    const eventId = await soonSession(w, 110);
    const req = alert(eventId, "Gate closed — part way");
    const through = intentsPort.emit;
    let first = true;
    const spy = vi.spyOn(intentsPort, "emit").mockImplementation(async (r, o) => {
      if (!first) return through(r, o);
      first = false;
      // Notifications takes the first recipient's alert, then fails.
      await through({ intents: r.intents.slice(0, 1) }, o);
      throw new Error("notifications failed part-way");
    });
    try {
      const b = await safety.sendEmergencyBroadcast(req, { authData: w.owner });
      // Anyone told makes the alert live for staff at once, whatever the failed chunk did next.
      await vi.waitFor(
        async () =>
          expect(
            (await safety.emergencyBroadcast({ id: b.id }, { authData: w.owner })).notifiedAt,
          ).not.toBeNull(),
        { timeout: 30_000, interval: 200 },
      );
      expect(
        await code(
          safety.discardEmergencyBroadcast(
            { idempotencyKey: idem(), id: b.id },
            { authData: w.owner },
          ),
        ),
      ).toBe("failed_precondition");
      // The job's retry confirms the chunk: the family sees it from their own notified_at.
      await vi.waitFor(
        async () =>
          expect(
            (await safety.myEmergencyAlerts({ authData: w.guardian })).alerts.map((x) => x.id),
          ).toContain(b.id),
        { timeout: 40_000, interval: 500 },
      );
      await settled(w, b.id, 40_000);
      expect(await guardianAlerts(b.id)).toHaveLength(1);
    } finally {
      spy.mockRestore();
    }
  }, 60_000);
});

describe("Send again, concurrently and with sessions (review B4, M1, M2)", () => {
  it("two Send again presses at once: the cancel step runs once, from the stored flag", async () => {
    const later = await soonSession(w, 120);
    const req = { ...alert(later, "Gate closed — concurrent"), cancelSessions: true };
    const b = await sendFailing(req);
    const spy = vi.spyOn(scheduling, "cancelSession");
    // The job acts for the sender through iam, which doesn't know the test world's members.
    const iamSpy = senderGrants(w.owner);
    try {
      const [x, y] = await Promise.all([
        safety.resendEmergencyBroadcast(
          { idempotencyKey: idem(), id: b.id },
          { authData: w.owner },
        ),
        safety.resendEmergencyBroadcast(
          { idempotencyKey: idem(), id: b.id },
          { authData: w.owner },
        ),
      ]);
      expect([x.id, y.id]).toEqual([b.id, b.id]);
      await settled(w, b.id);
      // The job runs the cancel step once the first chunk is confirmed.
      await vi.waitFor(
        async () =>
          expect(
            (await safety.emergencyBroadcast({ id: b.id }, { authData: w.owner }))
              .sessionsCancelled,
          ).toBe(1),
        { timeout: 30_000, interval: 250 },
      );
      expect(spy.mock.calls.filter((c) => c[0].eventId === later)).toHaveLength(1);
      expect(await guardianAlerts(b.id)).toHaveLength(1);
    } finally {
      iamSpy.mockRestore();
      spy.mockRestore();
    }
  });

  it("Send again of an alert that asked no cancelling reports none cancelled", async () => {
    const b = await sendFailing(alert(await soonSession(w, 130), "Gate closed — no cancel"));
    const sent = await safety.resendEmergencyBroadcast(
      { idempotencyKey: idem(), id: b.id },
      { authData: w.owner },
    );
    await settled(w, b.id);
    expect(sent.sessionsCancelled).toBe(0);
    expect(sent.notCancelled).toEqual([]);
  });

  it("two first sends with the same key at once: one broadcast, a replay, never a 500", async () => {
    const req = alert(await soonSession(w, 140), "Gate closed — same key");
    const [x, y] = await Promise.all([
      safety.sendEmergencyBroadcast(req, { authData: w.owner }),
      safety.sendEmergencyBroadcast(req, { authData: w.owner }),
    ]);
    expect(x.id).toBe(y.id);
    await settled(w, x.id);
    expect(await broadcastsTitled(req.title)).toBe(1);
    expect(await guardianAlerts(x.id)).toHaveLength(1);
  });

  it("a read-only academy can discard an alert nobody was told about", async () => {
    const b = await sendFailing(
      alert(await soonSession(w, 150), "Gate closed — read-only discard"),
    );
    const d = await safety.discardEmergencyBroadcast(
      { idempotencyKey: idem(), id: b.id },
      { authData: { ...w.owner, tenantReadOnly: true } },
    );
    expect(d.discardedAt).not.toBeNull();
  });
});

describe("review of de33507fa: running markers, confirm and crashed attempts", () => {
  const sql = async (q: string, params: unknown[]) =>
    withTenant(await getOrm(), w.owner, (em) => em.execute(q, params));
  const uuidOf = (id: string) => fromPublicId("emergencyBroadcast", id);

  it("N2: a second attempt never runs next to a live one, and Discard stays refused meanwhile", async () => {
    const b = await sendFailing(alert(await soonSession(w, 160), "Gate closed — two attempts"));
    const through = intentsPort.emit;
    let calls = 0;
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const spy = vi.spyOn(intentsPort, "emit").mockImplementation(async (r, o) => {
      if (r.intents[0]?.title !== b.title) return through(r, o);
      calls += 1;
      await gate;
      return through(r, o);
    });
    try {
      await safety.resendEmergencyBroadcast(
        { idempotencyKey: idem(), id: b.id },
        { authData: w.owner },
      );
      await vi.waitFor(() => expect(calls).toBe(1), { timeout: 30_000, interval: 50 });
      // A second press: its job finds the first attempt alive and sends nothing.
      await safety.resendEmergencyBroadcast(
        { idempotencyKey: idem(), id: b.id },
        { authData: w.owner },
      );
      await new Promise((r) => setTimeout(r, 2_000));
      expect(calls).toBe(1);
      const e = await safety
        .discardEmergencyBroadcast({ idempotencyKey: idem(), id: b.id }, { authData: w.owner })
        .then(
          () => null,
          (z: unknown) => z,
        );
      expect(fields(e)).toContainEqual({ field: "code", message: "safety_alert_sending" });
      release();
      const now = await settled(w, b.id);
      expect(now.discardedAt).toBeNull();
      expect(now.notifiedAt).not.toBeNull();
      expect(calls).toBe(chunksFor(b.recipients.length));
    } finally {
      release();
      spy.mockRestore();
    }
  });

  it("N2: a chunk that goes out after a discard makes the alert sent again (families got it)", async () => {
    const b = await sendFailing(alert(await soonSession(w, 170), "Gate closed — discard race"));
    const through = intentsPort.emit;
    const spy = vi.spyOn(intentsPort, "emit").mockImplementation(async (r, o) => {
      if (r.intents[0]?.title !== b.title) return through(r, o);
      // A discard slips in while the chunk is on its way (as with a stale marker).
      await sql(
        `UPDATE emergency_broadcasts SET discarded_at = now(), closed_at = now() WHERE id = ?`,
        [uuidOf(b.id)],
      );
      return through(r, o);
    });
    try {
      await safety.resendEmergencyBroadcast(
        { idempotencyKey: idem(), id: b.id },
        { authData: w.owner },
      );
      const sent = await settled(w, b.id);
      expect(sent).toMatchObject({ discardedAt: null, closedAt: null });
      expect(sent.notifiedAt).not.toBeNull();
      expect(await guardianAlerts(b.id)).toHaveLength(1);
    } finally {
      spy.mockRestore();
    }
  });

  it("N3: a chunk that went out but failed to be confirmed still makes the alert live", async () => {
    const req = alert(await soonSession(w, 180), "Gate closed — confirm fails");
    const restore = handoffHooks.afterEmit;
    let once = true;
    handoffHooks.afterEmit = async () => {
      if (once) {
        once = false;
        throw new Error("database blip after the hand-off");
      }
    };
    try {
      const b = await safety.sendEmergencyBroadcast(req, { authData: w.owner });
      // The chunk is retried by the job: live, once, for everyone.
      const done = await settled(w, b.id, 60_000);
      expect(done.notifiedAt).not.toBeNull();
      expect(
        (await safety.myEmergencyAlerts({ authData: w.guardian })).alerts.map((x) => x.id),
      ).toContain(b.id);
      expect(await guardianAlerts(b.id)).toHaveLength(1);
    } finally {
      handoffHooks.afterEmit = restore;
    }
  });

  it("N4: an attempt that throws right after its claim leaves no running marker", async () => {
    const b = await sendFailing(alert(await soonSession(w, 190), "Gate closed — early throw"));
    const restore = handoffHooks.afterClaim;
    let hits = 0;
    handoffHooks.afterClaim = async () => {
      hits += 1;
      throw new Error("crash right after the claim");
    };
    try {
      await safety.resendEmergencyBroadcast(
        { idempotencyKey: idem(), id: b.id },
        { authData: w.owner },
      );
      // The job's attempt claims the alert, throws, and takes its lease off again.
      await vi.waitFor(() => expect(hits).toBeGreaterThanOrEqual(1), {
        timeout: 30_000,
        interval: 50,
      });
      await vi.waitFor(
        async () => {
          const [row] = (await sql(
            `SELECT handoff_running FROM emergency_broadcasts WHERE id = ?`,
            [uuidOf(b.id)],
          )) as { handoff_running: number }[];
          expect(row!.handoff_running).toBe(0);
        },
        { timeout: 10_000, interval: 50 },
      );
      // Nobody was told and nothing runs: Discard is allowed (before the job's next retry).
      const d = await safety.discardEmergencyBroadcast(
        { idempotencyKey: idem(), id: b.id },
        { authData: w.owner },
      );
      expect(d.discardedAt).not.toBeNull();
    } finally {
      handoffHooks.afterClaim = restore;
    }
  });

  it("N4: a stale marker from a crashed attempt — Discard asks notifications first", async () => {
    // Nobody got it: the stale marker is cleared and the alert is discarded.
    const quiet = await sendFailing(alert(await soonSession(w, 200), "Gate closed — stale quiet"));
    await sql(
      `UPDATE emergency_broadcasts SET handoff_running = 1, handoff_started_at = now() - interval '3 minutes' WHERE id = ?`,
      [uuidOf(quiet.id)],
    );
    const d = await safety.discardEmergencyBroadcast(
      { idempotencyKey: idem(), id: quiet.id },
      { authData: w.owner },
    );
    expect(d.discardedAt).not.toBeNull();

    // Someone did get it before the crash: Discard is refused and the alert turns live.
    const told = await sendFailing(alert(await soonSession(w, 210), "Gate closed — stale told"));
    await sql(
      `UPDATE emergency_broadcasts SET handoff_running = 1, handoff_started_at = now() - interval '3 minutes' WHERE id = ?`,
      [uuidOf(told.id)],
    );
    await emitIntentsOrThrow(
      [
        {
          category: "safeguarding",
          kind: "emergency_alert",
          dedupeKey: `emergency_alert:${told.id}:${w.guardian.userID}`,
          recipientUserId: w.guardian.userID,
          athleteId: null,
          title: told.title,
          body: told.message,
          createdAt: new Date().toISOString(),
          data: { broadcastId: told.id, requiresAck: true },
        } as never,
      ],
      w.owner,
    );
    expect(
      await code(
        safety.discardEmergencyBroadcast(
          { idempotencyKey: idem(), id: told.id },
          { authData: w.owner },
        ),
      ),
    ).toBe("failed_precondition");
    const now = await safety.emergencyBroadcast({ id: told.id }, { authData: w.owner });
    expect(now.discardedAt).toBeNull();
    expect(now.notifiedAt).not.toBeNull();
  });

  it("L3: an unreadable delivery check shows the alert live, but records nothing and cancels nothing", async () => {
    const later = await soonSession(w, 220);
    const req = { ...alert(later, "Gate closed — unreadable check"), cancelSessions: true };
    const failEmit = vi
      .spyOn(intentsPort, "emit")
      .mockRejectedValueOnce(new Error("notifications unavailable"));
    const failCheck = vi
      .spyOn(notifications, "deliveredIntents")
      .mockRejectedValueOnce(new Error("notifications unavailable"));
    const cancels = vi.spyOn(scheduling, "cancelSession");
    // The job acts for the sender: iam answers with the sender's grants (test members live in AuthData).
    const grants = vi.spyOn(iam, "resolve").mockResolvedValue({
      grants: w.owner.grants,
      grantedPaths: w.owner.grantedPaths,
      version: 1,
    } as never);
    // No job by itself: this test drives the attempts by hand.
    const noJob = vi.spyOn(emergencyHandoff, "publish").mockResolvedValue("" as never);
    try {
      const b = await safety.sendEmergencyBroadcast(req, { authData: w.owner });
      const job = {
        version: 1 as const,
        dedupeKey: `emergency-handoff:${b.id}`,
        tenantId: w.tenantId,
        broadcastId: b.id,
        occurredAt: new Date().toISOString(),
      };
      await expect(onEmergencyHandoff(job)).rejects.toThrow("incomplete");
      const live = await safety.emergencyBroadcast({ id: b.id }, { authData: w.owner });
      expect(live.notifiedAt).not.toBeNull(); // visible: never hidden from someone who may have it
      expect(live.sessionsCancelled).toBe(0);
      expect(cancels.mock.calls.filter((c) => c[0].eventId === later)).toHaveLength(0);
      // A later confirmed delivery records it and runs the cancel step, once.
      await onEmergencyHandoff(job);
      const sent = await safety.emergencyBroadcast({ id: b.id }, { authData: w.owner });
      expect(sent.sessionsCancelled).toBe(1);
      expect(cancels.mock.calls.filter((c) => c[0].eventId === later)).toHaveLength(1);
    } finally {
      failEmit.mockRestore();
      failCheck.mockRestore();
      cancels.mockRestore();
      grants.mockRestore();
      noJob.mockRestore();
    }
  });
});

describe("review of 29f73639a: the cancel step and Discard's checks", () => {
  /** The job's message for an alert, as the topic would deliver it. */
  const jobFor = (id: string) => ({
    version: 1 as const,
    dedupeKey: `emergency-handoff:${id}`,
    tenantId: w.tenantId,
    broadcastId: id,
    occurredAt: new Date().toISOString(),
  });
  /** An alert live for visibility only (the request couldn't confirm a delivery). */
  const assumedLive = async (title: string, eventId: string) => {
    const b = await sendFailing({ ...alert(eventId, title), cancelSessions: true });
    await withTenant(await getOrm(), w.owner, (em) =>
      em.execute(
        `UPDATE emergency_broadcasts SET notified_at = now(), handoff_gave_up_at = NULL WHERE id = ?`,
        [fromPublicId("emergencyBroadcast", b.id)],
      ),
    );
    return b;
  };

  it("M2: when the job makes the confirmed delivery, it runs the cancel step with the sender's authority", async () => {
    const later = await soonSession(w, 240);
    const b = await assumedLive("Gate closed — job cancels", later);
    expect(b.sessionsCancelled).toBe(0);
    const iamSpy = senderGrants(w.owner);
    try {
      await onEmergencyHandoff(jobFor(b.id));
    } finally {
      iamSpy.mockRestore();
    }
    const now = await safety.emergencyBroadcast({ id: b.id }, { authData: w.owner });
    expect(now.sessionsCancelled).toBe(1);
    expect(now.cancelPending).toBe(false);
    expect(
      (await scheduling.sessionInfo({ eventId: later }, { authData: w.owner })).event.status,
    ).toBe("cancelled");
  });

  it("M2: if the job can't act for the sender, the step stays pending and 'Cancel the sessions' runs it", async () => {
    const later = await soonSession(w, 250);
    const b = await assumedLive("Gate closed — cancel pending", later);
    const noSender = vi.spyOn(iam, "resolve").mockRejectedValue(new Error("iam unavailable"));
    try {
      await onEmergencyHandoff(jobFor(b.id));
    } finally {
      noSender.mockRestore();
    }
    expect(
      (await safety.emergencyBroadcast({ id: b.id }, { authData: w.owner })).cancelPending,
    ).toBe(true);
    const done = await safety.resendEmergencyBroadcast(
      { idempotencyKey: idem(), id: b.id },
      { authData: w.owner },
    );
    expect(done).toMatchObject({ cancelPending: false, cancelRunning: false });
    expect(done.sessionsCancelled).toBe(1);
  });

  it("L3: Discard can't read notifications: refused with 'try again', never made live", async () => {
    const b = await sendFailing(alert(await soonSession(w, 260), "Gate closed — check down"));
    const down = vi
      .spyOn(notifications, "deliveredIntents")
      .mockRejectedValueOnce(new Error("notifications unavailable"));
    try {
      const e = await safety
        .discardEmergencyBroadcast({ idempotencyKey: idem(), id: b.id }, { authData: w.owner })
        .then(
          () => null,
          (x: unknown) => x,
        );
      expect(e).toMatchObject({ code: "unavailable" });
      expect(fields(e)).toContainEqual({ field: "code", message: "safety_alert_check_failed" });
    } finally {
      down.mockRestore();
    }
    const now = await safety.emergencyBroadcast({ id: b.id }, { authData: w.owner });
    expect(now).toMatchObject({ notifiedAt: null, discardedAt: null });
  });

  it("L3: after any failed attempt (not only a stale one), Discard asks notifications first", async () => {
    const b = await sendFailing(
      alert(await soonSession(w, 270), "Gate closed — fresh failure told"),
    );
    await emitIntentsOrThrow(
      [
        {
          category: "safeguarding",
          kind: "emergency_alert",
          dedupeKey: `emergency_alert:${b.id}:${w.guardian.userID}`,
          recipientUserId: w.guardian.userID,
          athleteId: null,
          title: b.title,
          body: b.message,
          createdAt: new Date().toISOString(),
          data: { broadcastId: b.id, requiresAck: true },
        } as never,
      ],
      w.owner,
    );
    expect(
      await code(
        safety.discardEmergencyBroadcast(
          { idempotencyKey: idem(), id: b.id },
          { authData: w.owner },
        ),
      ),
    ).toBe("failed_precondition");
    const now = await safety.emergencyBroadcast({ id: b.id }, { authData: w.owner });
    expect(now.discardedAt).toBeNull();
    expect(now.notifiedAt).not.toBeNull();
  });
});

describe("review of 23fc2ae83: the cancel step is never silent and never stuck", () => {
  type A = AuthData & { tenantID: string };
  const owner = () => w.owner as A;
  /** The job's message for an alert, as the topic would deliver it. */
  const jobFor = (id: string) => ({
    version: 1 as const,
    dedupeKey: `emergency-handoff:${id}`,
    tenantId: w.tenantId,
    broadcastId: id,
    occurredAt: new Date().toISOString(),
  });
  /** Set columns on the alert's row directly (the states a crash or a lost job leaves). */
  const setRow = async (id: string, set: string) =>
    withTenant(await getOrm(), w.owner, (em) =>
      em.execute(`UPDATE emergency_broadcasts SET ${set} WHERE id = ?`, [
        fromPublicId("emergencyBroadcast", id),
      ]),
    );
  const view = (id: string) => safety.emergencyBroadcast({ id }, { authData: w.owner });
  const status = async (eventId: string) =>
    (await scheduling.sessionInfo({ eventId }, { authData: w.owner })).event.status;
  /** An alert asking to cancel its session, with a confirmed delivery and no cancel run yet. */
  const confirmed = async (title: string, eventId: string, extra = "") => {
    const b = await sendFailing({ ...alert(eventId, title), cancelSessions: true });
    await setRow(b.id, `notified_at = now(), sent_recorded_at = now()${extra}`);
    return b;
  };

  it("M-A: scheduling can't be read: each session is listed as not cancelled and the console says so", async () => {
    const later = await soonSession(w, 280);
    // A confirmed delivery with the cancel step due: the step runs with the caller's authority.
    const b = await confirmed("Gate closed — schedule down", later);
    const through = scheduling.sessionInfo.bind(scheduling);
    const down = vi.spyOn(scheduling, "sessionInfo").mockImplementation((async (
      req: { eventId: string },
      opts?: unknown,
    ) => {
      if (req.eventId === later) throw new Error("scheduling unavailable");
      return through(req, opts as never);
    }) as never);
    try {
      expect(await runCancelIfDue(owner(), b.id)).toBe(true);
    } finally {
      down.mockRestore();
    }
    const sent = await view(b.id);
    expect(sent.notifiedAt).not.toBeNull();
    expect(sent.sessionsCancelled).toBe(0);
    expect(sent.notCancelled).toEqual([
      {
        eventId: later,
        reason: "cancel_failed",
        message: expect.stringMatching(/couldn't be reached/),
      },
    ]);
    expect(sent.cancelPending).toBe(false);
    // The console reads the same: not a plain "Alert sent".
    const now = await view(b.id);
    expect(now.notCancelled).toEqual(sent.notCancelled);
    expect(now.cancelPending).toBe(false);
    expect(await status(later)).toBe("scheduled");
  });

  it("M-A: a session gone from the schedule (not_found) is skipped, not listed", async () => {
    const later = await soonSession(w, 285);
    const b = await confirmed("Gate closed — session gone", later);
    const gone = vi.spyOn(scheduling, "sessionInfo").mockImplementation((async () => {
      throw Object.assign(new Error("session not found"), { code: "not_found" });
    }) as never);
    try {
      expect(await runCancelIfDue(owner(), b.id)).toBe(true);
    } finally {
      gone.mockRestore();
    }
    const now = await view(b.id);
    expect(now).toMatchObject({ sessionsCancelled: 0, notCancelled: [], cancelPending: false });
  });

  it("M-A: a claim with no result is pending; taken again only after the lease", async () => {
    const later = await soonSession(w, 290);
    // As a crashed run leaves it: claimed a minute ago, no result.
    const b = await confirmed(
      "Gate closed — stuck claim",
      later,
      ", cancel_claimed_at = now() - interval '1 minute'",
    );
    expect(await view(b.id)).toMatchObject({ cancelPending: true, cancelRunning: true });
    const pressed = await safety.resendEmergencyBroadcast(
      { idempotencyKey: idem(), id: b.id },
      { authData: w.owner },
    );
    expect(pressed).toMatchObject({ cancelPending: true, cancelRunning: true });
    // The press also asks for the hand-off: let that job finish before the lease is played with.
    await settled(w, b.id);
    await new Promise((r) => setTimeout(r, 1_000));
    // Inside the lease nobody takes it (that run may still be going).
    expect(await runCancelIfDue(owner(), b.id)).toBe(false);
    expect(await status(later)).toBe("scheduled");
    // After the lease the next path (here Close) takes it and finishes.
    await setRow(b.id, "cancel_claimed_at = now() - interval '6 minutes'");
    expect(await view(b.id)).toMatchObject({ cancelPending: true, cancelRunning: false });
    const closed = await safety.closeEmergencyBroadcast(
      { idempotencyKey: idem(), id: b.id },
      { authData: w.owner },
    );
    expect(closed).toMatchObject({
      sessionsCancelled: 1,
      cancelPending: false,
      cancelRunning: false,
    });
    expect(await status(later)).toBe("cancelled");
    // Done is done: no path runs it again.
    expect(await runCancelIfDue(owner(), b.id)).toBe(false);
  });

  it("an expired lease preserves cancellations made before the crashed run saved its result", async () => {
    const later = await soonSession(w, 292);
    const b = await confirmed(
      "Gate closed — cancelled before crash",
      later,
      ", cancel_claimed_at = now() - interval '6 minutes'",
    );
    // The old run completed the scheduling write but died before writing cancel_result.
    expect(await cancelAfterAlert(owner(), { ...b, eventIds: [later] })).toEqual({
      cancelled: 1,
      notCancelled: [],
    });
    expect(await view(b.id)).toMatchObject({ cancelPending: true, cancelRunning: false });
    const cancels = vi.spyOn(scheduling, "cancelSession");
    try {
      expect(await runCancelIfDue(owner(), b.id)).toBe(true);
      expect(cancels.mock.calls.filter((c) => c[0].eventId === later)).toHaveLength(0);
    } finally {
      cancels.mockRestore();
    }
    expect(await view(b.id)).toMatchObject({
      sessionsCancelled: 1,
      notCancelled: [],
      cancelPending: false,
      cancelRunning: false,
    });
  });

  it("an expired lease does not count a session cancelled for another reason", async () => {
    const later = await soonSession(w, 294);
    const b = await confirmed(
      "Gate closed — unrelated cancellation",
      later,
      ", cancel_claimed_at = now() - interval '6 minutes'",
    );
    await scheduling.cancelSession(
      { idempotencyKey: idem(), eventId: later, reason: "Coach unavailable" },
      { authData: w.owner },
    );
    expect(await runCancelIfDue(owner(), b.id)).toBe(true);
    expect(await view(b.id)).toMatchObject({
      sessionsCancelled: 0,
      notCancelled: [],
      cancelPending: false,
    });
  });

  it("M-A: two paths at once still cancel once", async () => {
    const later = await soonSession(w, 300);
    const b = await confirmed("Gate closed — two at once", later);
    const cancels = vi.spyOn(scheduling, "cancelSession");
    try {
      const [first, second, closed] = await Promise.all([
        runCancelIfDue(owner(), b.id),
        runCancelIfDue(owner(), b.id),
        safety.closeEmergencyBroadcast({ idempotencyKey: idem(), id: b.id }, { authData: w.owner }),
      ]);
      expect([first, second].filter(Boolean).length).toBeLessThanOrEqual(1);
      expect(closed.closedAt).not.toBeNull();
      expect(cancels.mock.calls.filter((c) => c[0].eventId === later)).toHaveLength(1);
    } finally {
      cancels.mockRestore();
    }
    expect(await view(b.id)).toMatchObject({ sessionsCancelled: 1, cancelPending: false });
    expect(await status(later)).toBe("cancelled");
  });

  it("the job asks iam for the sender only when a cancel is due, and passes iam's paths through", async () => {
    // A sender used for nothing else, so any iam call for them is the job's.
    const sender = authAs({
      tenantID: w.tenantId,
      grants: [grant("branch_manager", w.u10.path)],
      name: "Mona Manager",
    });
    const resolve = vi.spyOn(iam, "resolve");
    try {
      const plain = await sendFailing(
        alert(await soonSession(w, 310), "Gate closed — nothing to cancel"),
        sender,
      );
      // Live for visibility, so the job delivers it and confirms the delivery itself.
      await setRow(plain.id, "notified_at = now(), handoff_gave_up_at = NULL");
      await onEmergencyHandoff(jobFor(plain.id));
      expect((await view(plain.id)).handoffCompletedAt).not.toBeNull();
      expect(resolve.mock.calls.filter((c) => c[0].userID === sender.userID)).toEqual([]);
    } finally {
      resolve.mockRestore();
    }
    // Due: the sender's grants come from iam, and only iam's active paths are used. A grant on
    // U12 that iam doesn't list as active (expired) can't cancel the U12 session.
    const u10 = await soonSession(w, 320);
    const u12 = await soonSession(w, 330, { teamId: w.u12.id });
    const b = await sendFailing(
      {
        ...alert(u10, "Gate closed — expired grant"),
        eventIds: [u10, u12],
        cancelSessions: true,
      },
      w.owner,
    );
    await setRow(
      b.id,
      `notified_at = now(), handoff_gave_up_at = NULL, sent_by = '${fromPublicId("user", sender.userID)}'`,
    );
    const expired = { ...grant("branch_manager", w.u12.path), expiresAt: "2020-01-01T00:00:00Z" };
    const iamSpy = vi.spyOn(iam, "resolve").mockImplementation((async (req: { userID: string }) =>
      req.userID === sender.userID
        ? {
            grants: [...sender.grants, expired],
            grantedPaths: [w.u10.path],
            version: 1,
          }
        : { grants: [], grantedPaths: [], version: 1 }) as never);
    try {
      await onEmergencyHandoff(jobFor(b.id));
    } finally {
      iamSpy.mockRestore();
    }
    expect(await status(u10)).toBe("cancelled");
    expect(await status(u12)).toBe("scheduled");
    const now = await view(b.id);
    expect(now.sessionsCancelled).toBe(1);
    expect(now.notCancelled.map((x) => x.eventId)).toEqual([u12]);
  });
});
