import { fromPublicId, newPublicId, withGlobal, withTenant } from "@academorix/db";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { safety } from "~encore/clients";

import { emergencyDeliveryFailed } from "../../../../../platform/notifications/src/infra/topics";
import {
  emergencyDeliveriesHealthy,
  markUndelivered,
  undeliveredUnacknowledged,
} from "../modules/safety/listeners/emergency-delivery.listener";
import { BroadcastRow } from "../database/entities/entities";
import { getOrm } from "../database/orm";
import { emergencyPathState } from "../modules/emergency/actions/emergency-heartbeat.action";
import { careWorld, code, type CareWorld } from "./test-world";
import { idem } from "#lib/testing";
import { broadcastView } from "../modules/read_model/functions/views.function";

/*
 * ACA-2242, CTO ruling (25 Nov): an emergency push that failed for good (notifications' one
 * re-send failed too) is reported on `emergency-delivery-failed`. The alert's roll-call shows that
 * recipient "not delivered" until they acknowledge, and the emergency heartbeat's predicate is
 * false while any recipient of the last 24 h is not delivered and has not acknowledged.
 */

let w: CareWorld;
const made: string[] = [];

beforeAll(async () => {
  w = await careWorld("undelivered");
}, 120_000);

async function bypass<T>(statement: string, params: unknown[] = []): Promise<T> {
  return withGlobal(await getOrm(), async (em) => {
    await em.execute("select set_config('app.bypass_rls', 'on', true)");
    return em.execute(statement, params) as Promise<T>;
  });
}

afterAll(async () => {
  for (const id of made) {
    await bypass(`DELETE FROM emergency_recipients WHERE broadcast_id = ?::uuid`, [id]);
    await bypass(`DELETE FROM emergency_broadcasts WHERE id = ?::uuid`, [id]);
  }
});

/**
 * A live alert (notified) to these recipients, stored as the send leaves it: the hand-off
 * (emergency-handoff.ts) sets each recipient's own `notified_at` when its chunk is confirmed, and
 * the alert's `notified_at`, `handed_off` and `handoff_completed_at` from those rows (ACA-2190).
 * `waiting` are recipients the hand-off has not reached yet (no `notified_at`; the hand-off is not
 * complete while any remain).
 */
async function alertTo(
  users: readonly string[],
  { waiting = [] }: { waiting?: readonly string[] } = {},
): Promise<string> {
  const broadcastId = newPublicId("emergencyBroadcast");
  const id = fromPublicId("emergencyBroadcast", broadcastId);
  const tenant = fromPublicId("tenant", w.tenantId);
  made.push(id);
  await withTenant(await getOrm(), w.owner, async (em) => {
    await em.execute(
      `INSERT INTO emergency_broadcasts (id, tenant_id, kind, title, message, sent_by, sent_by_name,
                                         sent_at, notified_at, handed_off, handoff_completed_at)
       VALUES (?::uuid, ?::uuid, 'weather', 'Lightning', 'Inside now', ?::uuid, 'Owner', now(), now(), ?,
               ${waiting.length ? "NULL" : "now()"})`,
      [id, tenant, fromPublicId("user", w.owner.userID), users.length],
    );
    const rows = [
      ...users.map((u) => ({ u, notified: true })),
      ...waiting.map((u) => ({ u, notified: false })),
    ];
    for (const [i, r] of rows.entries())
      await em.execute(
        `INSERT INTO emergency_recipients (broadcast_id, user_id, tenant_id, name, role, athlete_ids,
                                           notified_at)
         VALUES (?::uuid, ?::uuid, ?::uuid, ?, 'guardian', '{}', ${r.notified ? "now()" : "NULL"})`,
        [id, fromPublicId("user", r.u), tenant, `Guardian ${i}`],
      );
  });
  return broadcastId;
}

const report = (broadcastId: string, user: string, failedAt = new Date()) => ({
  version: 1 as const,
  tenantId: w.tenantId,
  broadcastId,
  recipientUserId: user,
  deliveryId: newPublicId("delivery"),
  channel: "push",
  failedAt: failedAt.toISOString(),
});

async function view(broadcastId: string) {
  return withTenant(await getOrm(), w.owner, async (em) =>
    broadcastView(em, await em.findOneOrFail(BroadcastRow, { id: broadcastId as never })),
  );
}

async function acknowledge(broadcastId: string, user: string) {
  await withTenant(await getOrm(), w.owner, (em) =>
    em.execute(
      `UPDATE emergency_recipients SET ack_at = now(), ack_status = 'safe'
        WHERE broadcast_id = ?::uuid AND user_id = ?::uuid`,
      [fromPublicId("emergencyBroadcast", broadcastId), fromPublicId("user", user)],
    ),
  );
}

describe("the roll-call shows a recipient the alert could not reach (CTO ruling b1)", () => {
  it("a failed re-send reported by notifications reads 'not delivered' until they acknowledge", async () => {
    const [ana, ben] = [newPublicId("user"), newPublicId("user")];
    const b = await alertTo([ana, ben]);
    // Through the topic, as notifications publishes it.
    await emergencyDeliveryFailed.publish(report(b, ana));
    await vi.waitFor(
      async () => expect((await view(b)).rollCall).toMatchObject({ notDelivered: 1 }),
      { timeout: 20_000, interval: 100 },
    );
    const v = await view(b);
    const byUser = new Map(v.recipients.map((r) => [r.userId, r]));
    expect(byUser.get(ana)!.delivery).toBe("not_delivered");
    expect(byUser.get(ben)!.delivery).toBeNull();
    // Still pending in the roll-call, and marked there too.
    expect(v.rollCall.pending.find((p) => p.userId === ana)?.delivery).toBe("not_delivered");

    // A redelivered report changes nothing; an acknowledgement answers it.
    expect(await markUndelivered(report(b, ana))).toBe(0);
    await acknowledge(b, ana);
    const after = await view(b);
    expect(after.rollCall.notDelivered).toBe(0);
    expect(after.recipients.find((r) => r.userId === ana)!.delivery).toBeNull();
  }, 60_000);

  it("a report for another academy's alert changes nothing here (RLS)", async () => {
    const ana = newPublicId("user");
    const b = await alertTo([ana]);
    const other = { ...report(b, ana), tenantId: newPublicId("tenant") };
    expect(await markUndelivered(other)).toBe(0);
    expect((await view(b)).rollCall.notDelivered).toBe(0);
    // A malformed id is ignored, never retried.
    expect(await markUndelivered({ ...report(b, ana), broadcastId: "nope" })).toBe(0);
  }, 60_000);
});

describe("the emergency heartbeat's delivery predicate (CTO ruling b2)", () => {
  it("is false while a recipient of the last 24 h is not delivered and unacknowledged; true once acknowledged or older", async () => {
    expect(await undeliveredUnacknowledged()).toBe(0);
    expect(await emergencyDeliveriesHealthy()).toBe(true);

    const [ana, ben] = [newPublicId("user"), newPublicId("user")];
    const b = await alertTo([ana, ben]);
    expect(await markUndelivered(report(b, ana))).toBe(1);
    expect(await undeliveredUnacknowledged()).toBe(1);
    expect(await emergencyDeliveriesHealthy()).toBe(false);

    await acknowledge(b, ana);
    expect(await emergencyDeliveriesHealthy()).toBe(true);

    // Not delivered 25 hours ago and never acknowledged: outside the window.
    const old = await alertTo([ben]);
    expect(await markUndelivered(report(old, ben, new Date(Date.now() - 25 * 3_600_000)))).toBe(1);
    expect(await emergencyDeliveriesHealthy()).toBe(true);
    // The same row seen from a day earlier is inside the window: the boundary is the 24 h.
    expect(await emergencyDeliveriesHealthy(new Date(Date.now() - 2 * 3_600_000))).toBe(false);
  }, 60_000);
});

/*
 * ACA-2251 (completes ACA-2242): a recipient with no working device (no push token, or the
 * provider answered "bounced") is reported with reason "no_device": "not delivered" in the
 * roll-call with that reason, never counted by the heartbeat. Closing an alert with anyone still
 * "not delivered" needs staff to confirm, per person, that they reached them another way; that
 * confirmation is their acknowledgement (status "reached", who and when) and clears the heartbeat.
 */
const recipientOf = async (b: string, user: string) =>
  (await view(b)).recipients.find((r) => r.userId === user)!;

const fields = (e: unknown) =>
  (e as { details?: { fields?: { field: string; message: string }[] } }).details?.fields ?? [];

const close = (id: string) =>
  safety.closeEmergencyBroadcast({ idempotencyKey: idem(), id }, { authData: w.owner });

const reached = (id: string, userIds: string[]) =>
  safety.confirmEmergencyReached({ idempotencyKey: idem(), id, userIds }, { authData: w.owner });

describe("not delivered: the reason (ACA-2251)", () => {
  it("no working device reads 'not delivered, no_device' and never holds the heartbeat", async () => {
    const [ana, ben] = [newPublicId("user"), newPublicId("user")];
    const b = await alertTo([ana, ben]);
    const before = await undeliveredUnacknowledged();
    expect(await markUndelivered({ ...report(b, ana), reason: "no_device" })).toBe(1);
    // A report without a reason (published before ACA-2251) is "failed".
    expect(await markUndelivered(report(b, ben))).toBe(1);
    const v = await view(b);
    expect(v.rollCall.notDelivered).toBe(2);
    expect(await recipientOf(b, ana)).toMatchObject({
      delivery: "not_delivered",
      deliveryReason: "no_device",
    });
    expect(await recipientOf(b, ben)).toMatchObject({
      delivery: "not_delivered",
      deliveryReason: "failed",
    });
    // Only the failed push counts for the heartbeat.
    expect((await undeliveredUnacknowledged()) - before).toBe(1);
    await acknowledge(b, ben);
    expect(await undeliveredUnacknowledged()).toBe(before);
    await acknowledge(b, ana);
  }, 60_000);

  it("a no_device report arrives through the topic too", async () => {
    const ana = newPublicId("user");
    const b = await alertTo([ana]);
    await emergencyDeliveryFailed.publish({ ...report(b, ana), reason: "no_device" });
    await vi.waitFor(
      async () => expect((await recipientOf(b, ana)).deliveryReason).toBe("no_device"),
      { timeout: 20_000, interval: 100 },
    );
    await acknowledge(b, ana);
  }, 60_000);
});

describe("closing an alert with people it could not reach (ACA-2251)", () => {
  it("is refused until staff confirm each was reached another way; that is their ack", async () => {
    const [ana, ben, cai] = [newPublicId("user"), newPublicId("user"), newPublicId("user")];
    const b = await alertTo([ana, ben, cai]);
    const before = await undeliveredUnacknowledged();
    await markUndelivered(report(b, ana));
    await markUndelivered({ ...report(b, ben), reason: "no_device" });
    expect((await undeliveredUnacknowledged()) - before).toBe(1);

    // Close refused, with a clear code, while anyone is unconfirmed.
    const refused = await close(b).then(
      () => null,
      (e: unknown) => e,
    );
    expect(refused).toMatchObject({ code: "failed_precondition" });
    expect(fields(refused)).toContainEqual({
      field: "code",
      message: "safety_emergency_close_unconfirmed_undelivered",
    });
    expect((await view(b)).closedAt).toBeNull();

    // Only "not delivered" people can be confirmed (cai was delivered).
    expect(await code(reached(b, [cai]))).toBe("invalid_argument");
    expect(await code(reached(b, []))).toBe("invalid_argument");

    // Confirming one is not enough.
    const one = await reached(b, [ana]);
    expect(one.recipients.find((r) => r.userId === ana)).toMatchObject({
      ack: { status: "reached", byName: expect.any(String) },
      delivery: null,
      deliveryReason: null,
    });
    expect(one.rollCall.notDelivered).toBe(1);
    // The heartbeat clears once the failed one is confirmed (the no_device one never held it).
    expect(await undeliveredUnacknowledged()).toBe(before);
    expect(await code(close(b))).toBe("failed_precondition");

    // Both confirmed (a repeat is harmless): close goes through.
    const both = await reached(b, [ana, ben]);
    expect(both.rollCall.notDelivered).toBe(0);
    expect(both.rollCall.acknowledged).toBe(2);
    const ack = both.recipients.find((r) => r.userId === ben)!.ack!;
    expect(ack.status).toBe("reached");
    expect(Date.parse(ack.at)).toBeGreaterThan(Date.now() - 60_000);
    // Who, on the row: the caller.
    const [row] = await bypass<{ ack_by: string }[]>(
      `SELECT ack_by::text AS ack_by FROM emergency_recipients WHERE broadcast_id = ?::uuid AND user_id = ?::uuid`,
      [fromPublicId("emergencyBroadcast", b), fromPublicId("user", ben)],
    );
    expect(row!.ack_by).toBe(fromPublicId("user", w.owner.userID));
    const closed = await close(b);
    expect(closed.closedAt).not.toBeNull();
    // Closed: nothing more to confirm.
    expect(await code(reached(b, [ana]))).toBe("failed_precondition");
  }, 60_000);

  it("the heartbeat state (the beat's own predicate) clears after the confirmation", async () => {
    const ana = newPublicId("user");
    const b = await alertTo([ana]);
    await markUndelivered(report(b, ana));
    expect((await emergencyPathState()).healthy).toBe(false);
    await reached(b, [ana]);
    const state = await emergencyPathState();
    expect(state.undelivered).toBe(0);
    await close(b);
  }, 60_000);

  it("an alert with everyone delivered closes as before", async () => {
    const ana = newPublicId("user");
    const b = await alertTo([ana]);
    expect((await close(b)).closedAt).not.toBeNull();
  }, 60_000);
});

describe("the family still sees a staff 'reached' alert as unanswered (ACA-2251 read-3)", () => {
  it("counts in openAlerts and the banner until the guardian answers", async () => {
    const before = (await safety.familySafety({ authData: w.guardian })).openAlerts;
    const b = await alertTo([w.guardian.userID]);
    expect((await safety.familySafety({ authData: w.guardian })).openAlerts).toBe(before + 1);
    await markUndelivered({ ...report(b, w.guardian.userID), reason: "no_device" });
    await reached(b, [w.guardian.userID]);
    // Staff reached them another way: still the family's to answer.
    expect((await safety.familySafety({ authData: w.guardian })).openAlerts).toBe(before + 1);
    const mine = (await safety.myEmergencyAlerts({ authData: w.guardian })).alerts.find(
      (x) => x.id === b,
    );
    expect(mine?.myAck).toBeNull();
    // Their own answer clears it, and replaces the staff confirmation.
    await safety.acknowledgeEmergency(
      { idempotencyKey: idem(), broadcastId: b, status: "safe" },
      { authData: w.guardian },
    );
    expect((await safety.familySafety({ authData: w.guardian })).openAlerts).toBe(before);
    expect(await recipientOf(b, w.guardian.userID)).toMatchObject({
      ack: { status: "safe", byName: null },
    });
    await close(b);
  }, 60_000);
});

/*
 * The family's open-alert count reads an alert as theirs to answer when it was handed to them (their
 * own `notified_at`, ACA-2190) and they have not answered it, or only staff confirmed they reached
 * them another way (ACA-2251). The "reached" branch never widens who sees an alert: not before the
 * hand-off reaches them, and never across academies.
 */
describe("the family's open alerts stay their own (ACA-2251 read-3, refusal paths)", () => {
  const ack = (as: CareWorld["guardian"], broadcastId: string) =>
    safety.acknowledgeEmergency(
      { idempotencyKey: idem(), broadcastId, status: "safe" },
      { authData: as },
    );
  const listed = async (as: CareWorld["guardian"], broadcastId: string) =>
    (await safety.myEmergencyAlerts({ authData: as })).alerts.some((x) => x.id === broadcastId);
  const ackStatusOf = async (broadcastId: string, user: string) =>
    (
      await bypass<{ ack_status: string | null }[]>(
        `SELECT ack_status FROM emergency_recipients WHERE broadcast_id = ?::uuid AND user_id = ?::uuid`,
        [fromPublicId("emergencyBroadcast", broadcastId), fromPublicId("user", user)],
      )
    )[0]?.ack_status;

  it("a recipient the hand-off has not reached yet never counts, even after staff's 'reached'", async () => {
    const before = (await safety.familySafety({ authData: w.guardian })).openAlerts;
    const b = await alertTo([], { waiting: [w.guardian.userID] });
    expect((await safety.familySafety({ authData: w.guardian })).openAlerts).toBe(before);
    expect(await listed(w.guardian, b)).toBe(false);

    await markUndelivered({ ...report(b, w.guardian.userID), reason: "no_device" });
    await reached(b, [w.guardian.userID]);
    expect(await ackStatusOf(b, w.guardian.userID)).toBe("reached");
    // Still not handed to them: not counted, not listed, and they cannot answer it.
    expect((await safety.familySafety({ authData: w.guardian })).openAlerts).toBe(before);
    expect(await listed(w.guardian, b)).toBe(false);
    expect(await code(ack(w.guardian, b))).toBe("not_found");
    expect(await ackStatusOf(b, w.guardian.userID)).toBe("reached");
  }, 60_000);

  describe("across academies (RLS)", () => {
    let other: CareWorld;
    beforeAll(async () => {
      other = await careWorld("undelivered-b");
    }, 120_000);

    it("another academy's guardian never sees, counts or answers this academy's alert", async () => {
      const before = (await safety.familySafety({ authData: other.guardian })).openAlerts;
      // An alert here addressed to the other academy's guardian's user id, handed off, then
      // confirmed "reached": both branches of the open-alert filter would match the row.
      const b = await alertTo([other.guardian.userID]);
      await markUndelivered({ ...report(b, other.guardian.userID), reason: "no_device" });
      await reached(b, [other.guardian.userID]);
      expect(await ackStatusOf(b, other.guardian.userID)).toBe("reached");

      expect((await safety.familySafety({ authData: other.guardian })).openAlerts).toBe(before);
      expect(await listed(other.guardian, b)).toBe(false);
      expect(await code(ack(other.guardian, b))).toBe("not_found");
      // Nothing changed on this academy's row.
      expect(await ackStatusOf(b, other.guardian.userID)).toBe("reached");
      // A report for this alert sent as the other academy changes nothing either.
      const cai = newPublicId("user");
      const c = await alertTo([cai]);
      expect(
        await markUndelivered({ ...report(c, cai), tenantId: other.tenantId, reason: "no_device" }),
      ).toBe(0);
      expect((await recipientOf(c, cai)).delivery).toBeNull();
      await close(b);
      await close(c);
    }, 60_000);
  });
});
