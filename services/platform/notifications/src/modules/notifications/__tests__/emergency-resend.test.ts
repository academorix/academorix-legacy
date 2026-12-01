import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import type { NotificationIntent } from "@academorix/domain";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { tenancy } from "~encore/clients";

import { makeWorld, type World } from "../../../../../../academorix/money/commerce/src/__tests__/test-world";
import {
  dispatchHooks,
  overrideUndeliveredPublisher,
  reapInterruptedDeliveries,
  reportUndeliveredEmergencies,
} from "../services/core.service";
import { overrideDispatchPublisher } from "../services/dispatch-request.service";
import { drainLane } from "../listeners/dispatcher.listener";
import type { EmergencyDeliveryFailedV1 } from "../../../infra/topics";
import { deliverIntents } from "../services/fanout.service";
import { getOrm } from "../../../database/orm";
import { resetProviderLimits } from "../services/rate-limits.service";

/*
 * ACA-2242, CTO ruling (25 Nov): an emergency push (priority 0) the provider may have seen — its
 * provider call was marked, then the run died before the outcome — is sent ONCE more by the
 * reaper, with the same delivery id as the provider's idempotency key, and never a third time.
 * If the re-send fails, or the row is found unfinished again, it is failed for good and reported to
 * safety (`emergency-delivery-failed`: "not delivered" in the roll-call, the heartbeat unhealthy).
 * Everything else keeps "failed for a person, never re-sent".
 *
 * A "kill" is the run throwing after the provider answered and before the outcome is committed:
 * the row stays `sending` with its provider call marked, exactly as a process that died there.
 */

let W: World;

beforeAll(async () => {
  W = await makeWorld("ers");
}, 120_000);

/** Provider calls seen, and the runs to kill: channel → attempt numbers (1 = first call). */
let calls: { deliveryId: string; channel: string; key: string }[] = [];
let killOn: { channel: string; attempts: number[] } = { channel: "push", attempts: [] };

const callsOf = (deliveryId: string) => calls.filter((c) => c.deliveryId === deliveryId);

function watch() {
  calls = [];
  overrideDispatchPublisher(async () => {});
  vi.spyOn(tenancy, "tenantSummaries").mockResolvedValue({
    tenants: [{ sandbox: false, setupMode: false }],
  } as never);
  dispatchHooks.providerCall = (deliveryId, channel, key) =>
    calls.push({ deliveryId, channel, key });
  dispatchHooks.afterAttempt = (deliveryId) => {
    const mine = callsOf(deliveryId);
    if (mine[0]?.channel === killOn.channel && killOn.attempts.includes(mine.length))
      throw new Error("killed");
  };
}

afterEach(() => {
  overrideDispatchPublisher(null);
  overrideUndeliveredPublisher(null);
  resetProviderLimits();
  dispatchHooks.beforeSend = async () => {};
  dispatchHooks.afterAttempt = () => {};
  dispatchHooks.providerCall = () => {};
  dispatchHooks.outcome = (_id, out) => out;
  killOn = { channel: "push", attempts: [] };
  vi.restoreAllMocks();
});

const inTenant = async <T = unknown>(sql: string, params: unknown[] = []): Promise<T> =>
  withTenant(await getOrm(), { tenantID: W.tenantId }, (em) =>
    em.execute(sql, params),
  ) as Promise<T>;

/**
 * Rows this academy left `sending` look older than the reaper's stuck time (default 15 minutes):
 * the reaper reads the database's clock (ACA-1157), so the rows are aged, not the clock moved.
 */
async function reap(): Promise<number> {
  await inTenant(
    `UPDATE deliveries SET updated_at = now() - interval '16 minutes'
      WHERE tenant_id = ?::uuid AND status = 'sending'`,
    [fromPublicId("tenant", W.tenantId)],
  );
  return reapInterruptedDeliveries(W.tenantId);
}

async function withDevice(user: string) {
  await inTenant(
    `INSERT INTO push_devices (id, tenant_id, user_id, platform, token, created_at)
     VALUES (gen_random_uuid(), ?::uuid, ?::uuid, 'ios', ?, now())`,
    [fromPublicId("tenant", W.tenantId), fromPublicId("user", user), `ExponentPushToken[${user}]`],
  );
  // Quiet hours off: a run at night in the academy's zone would defer a non-urgent push.
  await inTenant(
    `INSERT INTO preferences (tenant_id, user_id, preference, updated_at)
     VALUES (?::uuid, ?::uuid, '{"quietHours":{"enabled":false,"start":"22:00","end":"07:00"}}'::jsonb, now())
     ON CONFLICT (tenant_id, user_id) DO UPDATE SET preference = EXCLUDED.preference`,
    [fromPublicId("tenant", W.tenantId), fromPublicId("user", user)],
  );
}

const emergency = (broadcastId: string, user: string): NotificationIntent =>
  ({
    category: "safeguarding",
    kind: "emergency_alert",
    dedupeKey: `emergency_alert:${broadcastId}:${user}`,
    recipientUserId: user,
    title: "Lightning — pitch closed",
    body: "Training is paused; athletes are inside the clubhouse.",
    createdAt: new Date().toISOString(),
    data: { broadcastId, requiresAck: true },
  }) as unknown as NotificationIntent;

interface Row {
  id: string;
  status: string;
  priority: number;
  marked: boolean;
  resent: boolean;
  next_retry_at: Date | null;
  last_error: string | null;
}

/** The delivery rows of one notification data key, by channel. */
async function rowOf(key: string, value: string, channel: string): Promise<Row> {
  const [row] = await inTenant<Row[]>(
    `SELECT d.id::text AS id, d.status, d.priority, d.provider_call_at IS NOT NULL AS marked,
            d.resent_at IS NOT NULL AS resent, d.next_retry_at, d.last_error
       FROM deliveries d JOIN notifications n ON n.id = d.notification_id AND n.tenant_id = d.tenant_id
      WHERE n.data->>? = ? AND d.channel = ?`,
    [key, value, channel],
  );
  return row!;
}

/** One emergency to one recipient with a device; its first push is attempted inside the call. */
async function sendEmergency() {
  const user = newPublicId("user");
  await withDevice(user);
  const broadcastId = newPublicId("emergencyBroadcast");
  await deliverIntents(W.tenantId, [emergency(broadcastId, user)]);
  const push = await rowOf("broadcastId", broadcastId, "push");
  return { user, broadcastId, push, deliveryId: `${push.id}` };
}

const publicDelivery = (uuid: string) =>
  calls.find((c) => fromPublicId("delivery", c.deliveryId) === uuid)?.deliveryId ?? "";

describe("an emergency push cut off after its provider call (CTO ruling b)", () => {
  it("is re-sent once with the same idempotency key, and never a third time", async () => {
    watch();
    killOn = { channel: "push", attempts: [1] };
    const { broadcastId, push } = await sendEmergency();
    // The first attempt: marked, the provider called, then the run died.
    expect(push).toMatchObject({ status: "sending", priority: 0, marked: true, resent: false });
    const id = publicDelivery(push.id);
    expect(callsOf(id)).toHaveLength(1);

    // The reaper puts it back once; the urgent lane sends it.
    expect(await reap()).toBeGreaterThanOrEqual(1);
    expect(await rowOf("broadcastId", broadcastId, "push")).toMatchObject({
      status: "queued",
      resent: true,
    });
    await drainLane(W.tenantId, "urgent");
    expect(await rowOf("broadcastId", broadcastId, "push")).toMatchObject({ status: "sent" });

    // Further cycles send nothing more.
    await reap();
    await drainLane(W.tenantId, "urgent");
    await drainLane(W.tenantId, "bulk");
    const mine = callsOf(id);
    expect(mine).toHaveLength(2);
    // The same key both times: the delivery id (one per recipient × channel).
    expect(mine.map((c) => c.key)).toEqual([id, id]);
  }, 60_000);

  it("found unfinished a second time: failed for good, reported to safety once, no third send", async () => {
    watch();
    killOn = { channel: "push", attempts: [1, 2] };
    const { user, broadcastId, push } = await sendEmergency();
    const id = publicDelivery(push.id);
    await reap();
    await drainLane(W.tenantId, "urgent");
    // The re-send died too: still `sending`, marked, re-sent once.
    expect(await rowOf("broadcastId", broadcastId, "push")).toMatchObject({
      status: "sending",
      marked: true,
      resent: true,
    });
    await reap();
    const failed = await rowOf("broadcastId", broadcastId, "push");
    expect(failed).toMatchObject({ status: "failed", next_retry_at: null });
    expect(failed.last_error).toMatch(/^interrupted/);

    const reported: EmergencyDeliveryFailedV1[] = [];
    overrideUndeliveredPublisher(async (m) => void reported.push(m));
    await reportUndeliveredEmergencies(W.tenantId);
    await reportUndeliveredEmergencies(W.tenantId);
    const ours = reported.filter((m) => m.broadcastId === broadcastId);
    expect(ours).toEqual([
      expect.objectContaining({
        version: 1,
        tenantId: W.tenantId,
        broadcastId,
        recipientUserId: user,
        deliveryId: id,
        channel: "push",
        reason: "failed",
      }),
    ]);
    // Ids and a time only: no title, body or name travels.
    expect(Object.keys(ours[0]!).sort()).toEqual(
      [
        "broadcastId",
        "channel",
        "deliveryId",
        "failedAt",
        "reason",
        "recipientUserId",
        "tenantId",
        "version",
      ].sort(),
    );

    await drainLane(W.tenantId, "urgent");
    await reap();
    expect(callsOf(id)).toHaveLength(2);
  }, 60_000);

  it("the re-send fails at the provider: failed for good (no further retry) and reported", async () => {
    watch();
    killOn = { channel: "push", attempts: [1] };
    dispatchHooks.outcome = (deliveryId, out) =>
      callsOf(deliveryId).length === 2 && callsOf(deliveryId)[0]?.channel === "push"
        ? { status: "failed", error: "expo:InvalidCredentials" }
        : out;
    const { broadcastId, push } = await sendEmergency();
    const id = publicDelivery(push.id);
    await reap();
    await drainLane(W.tenantId, "urgent");
    const row = await rowOf("broadcastId", broadcastId, "push");
    expect(row).toMatchObject({ status: "failed", resent: true, next_retry_at: null });
    expect(row.last_error).toBe("expo:InvalidCredentials");

    const reported: EmergencyDeliveryFailedV1[] = [];
    overrideUndeliveredPublisher(async (m) => void reported.push(m));
    await reportUndeliveredEmergencies(W.tenantId);
    expect(reported.filter((m) => m.broadcastId === broadcastId)).toHaveLength(1);

    await reap();
    await drainLane(W.tenantId, "urgent");
    expect(callsOf(id)).toHaveLength(2);
  }, 60_000);

  it("a report the bus refuses is tried again by the next cycle", async () => {
    watch();
    killOn = { channel: "push", attempts: [1, 2] };
    const { broadcastId } = await sendEmergency();
    await reap();
    await drainLane(W.tenantId, "urgent");
    await reap();
    overrideUndeliveredPublisher(async () => {
      throw new Error("pubsub unavailable");
    });
    await reportUndeliveredEmergencies(W.tenantId);
    const reported: EmergencyDeliveryFailedV1[] = [];
    overrideUndeliveredPublisher(async (m) => void reported.push(m));
    await reportUndeliveredEmergencies(W.tenantId);
    expect(reported.filter((m) => m.broadcastId === broadcastId)).toHaveLength(1);
  }, 60_000);
});

describe("everything that is not an emergency push keeps fail-not-resend", () => {
  it("an announcement push cut off after its provider call is failed for a person, never re-sent", async () => {
    watch();
    killOn = { channel: "push", attempts: [1] };
    const user = newPublicId("user");
    await withDevice(user);
    const announcementId = newPublicId("announcement");
    await deliverIntents(W.tenantId, [
      {
        category: "announcements",
        kind: "announcement",
        dedupeKey: `announcement:${announcementId}:${user}`,
        recipientUserId: user,
        title: "Kit day",
        body: "New kit is ready at the front desk.",
        createdAt: new Date().toISOString(),
        channels: ["push"],
        data: { announcementId },
      } as unknown as NotificationIntent,
    ]);
    const before = await rowOf("announcementId", announcementId, "push");
    expect(before).toMatchObject({ status: "sending", marked: true, priority: 8 });
    const id = publicDelivery(before.id);

    await reap();
    const after = await rowOf("announcementId", announcementId, "push");
    expect(after).toMatchObject({ status: "failed", resent: false, next_retry_at: null });
    expect(after.last_error).toMatch(/^interrupted/);
    await drainLane(W.tenantId, "bulk");
    await drainLane(W.tenantId, "urgent");
    expect(callsOf(id)).toHaveLength(1);
  }, 60_000);

  it("an emergency's email (priority 1) cut off after its provider call is failed, not re-sent", async () => {
    watch();
    const { broadcastId } = await sendEmergency();
    // The recipient has no address, so stand the email row in the state a crash leaves.
    const email = await rowOf("broadcastId", broadcastId, "email");
    expect(email.priority).toBe(1);
    await inTenant(
      `UPDATE deliveries SET status = 'sending', provider_call_at = now(), next_retry_at = NULL
        WHERE id = ?::uuid`,
      [email.id],
    );
    await reap();
    expect(await rowOf("broadcastId", broadcastId, "email")).toMatchObject({
      status: "failed",
      resent: false,
      next_retry_at: null,
    });
    // Not an emergency push: never reported as "not delivered".
    const reported: EmergencyDeliveryFailedV1[] = [];
    overrideUndeliveredPublisher(async (m) => void reported.push(m));
    await reportUndeliveredEmergencies(W.tenantId);
    expect(reported.filter((m) => m.broadcastId === broadcastId)).toEqual([]);
  }, 60_000);
});

describe("an emergency push that could not go at all (ACA-2251)", () => {
  it("no working device: a skipped push row (priority 0), reported once as no_device", async () => {
    watch();
    const user = newPublicId("user"); // no push device
    const broadcastId = newPublicId("emergencyBroadcast");
    const [r] = await deliverIntents(W.tenantId, [emergency(broadcastId, user)]);
    // The plan is unchanged (push skipped for no device; the SMS fallback rule still sees that).
    expect(r!.decisions.find((d) => d.channel === "push")).toMatchObject({
      action: "skip",
      reason: "no_push_permission",
    });
    const push = await rowOf("broadcastId", broadcastId, "push");
    expect(push).toMatchObject({
      status: "skipped",
      priority: 0,
      marked: false,
      next_retry_at: null,
      last_error: "no registered device",
    });
    // Nothing was sent for it.
    expect(callsOf(publicDelivery(push.id))).toHaveLength(0);
    await drainLane(W.tenantId, "urgent");
    expect(await rowOf("broadcastId", broadcastId, "push")).toMatchObject({ status: "skipped" });

    const reported: EmergencyDeliveryFailedV1[] = [];
    overrideUndeliveredPublisher(async (m) => void reported.push(m));
    await reportUndeliveredEmergencies(W.tenantId);
    await reportUndeliveredEmergencies(W.tenantId);
    const ours = reported.filter((m) => m.broadcastId === broadcastId);
    expect(ours).toEqual([
      expect.objectContaining({ recipientUserId: user, channel: "push", reason: "no_device" }),
    ]);
  }, 60_000);

  it("a push the provider answered 'bounced' (dead token) is reported as no_device", async () => {
    watch();
    dispatchHooks.outcome = (_id, out) =>
      ({ ...out, status: "bounced", error: "DeviceNotRegistered" }) as never;
    const { user, broadcastId } = await sendEmergency();
    expect(await rowOf("broadcastId", broadcastId, "push")).toMatchObject({
      status: "bounced",
      next_retry_at: null,
    });
    const reported: EmergencyDeliveryFailedV1[] = [];
    overrideUndeliveredPublisher(async (m) => void reported.push(m));
    await reportUndeliveredEmergencies(W.tenantId);
    expect(reported.filter((m) => m.broadcastId === broadcastId)).toEqual([
      expect.objectContaining({ recipientUserId: user, reason: "no_device" }),
    ]);
  }, 60_000);

  it("a member with a device gets no skipped row; another kind with no device gets none", async () => {
    watch();
    const { broadcastId } = await sendEmergency();
    expect((await rowOf("broadcastId", broadcastId, "push")).status).not.toBe("skipped");
    const user = newPublicId("user");
    const announcementId = newPublicId("announcement");
    await deliverIntents(W.tenantId, [
      {
        category: "announcements",
        kind: "announcement",
        dedupeKey: `announcement:${announcementId}:${user}`,
        recipientUserId: user,
        title: "Kit day",
        body: "New kit is ready at the front desk.",
        createdAt: new Date().toISOString(),
        channels: ["push"],
        data: { announcementId },
      } as unknown as NotificationIntent,
    ]);
    expect(await rowOf("announcementId", announcementId, "push")).toBeUndefined();
  }, 60_000);
});
