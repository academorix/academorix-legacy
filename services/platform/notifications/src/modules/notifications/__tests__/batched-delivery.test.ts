import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { identity, notifications, settings, tenancy } from "~encore/clients";

import { makeWorld, type World } from "../../../../../../pay/commerce/src/__tests__/test-world";
import { db as identityDb } from "../../../../../../id/identity/src/database/database";
import { getOrm as identityOrm } from "../../../../../../id/identity/src/database/orm";
import { batchScope, withBatchScope } from "../functions/batch-reads.function";
import { overrideEmailSender } from "../services/channels.service";
import type { NotificationIntent } from "@academorix/domain";
import { deliveryPriority, dispatchHooks } from "../services/core.service";
import { overrideDispatchPublisher, type DispatchLane } from "../services/dispatch-request.service";
import { drainLane } from "../listeners/dispatcher.listener";
import { deliverIntents as record } from "../services/fanout.service";
import { getOrm } from "../../../database/orm";
import {
  isBackpressure,
  noteAnswer,
  overrideProviderRates,
  pausedFor,
  resetProviderLimits,
  takeToken,
} from "../services/rate-limits.service";

/*
 * ACA-2242 on today's fan-out (`fanout.ts`, option (b)): the dispatch lanes are durable,
 * exactly-once and emergency-first.
 *
 *   - A bulk sender (`lanes`: announcements, marketing) records its rows and wakes the lanes.
 *   - An emergency emitted during a 1,200-recipient announcement is sent before it finishes.
 *   - A dispatcher killed half-way and restarted sends each message exactly once.
 *   - Tenant B's recipients never get tenant A's message, branding or settings.
 *   - Provider limits: tokens are paced; 429 / throttle / 5xx pause the provider, and while one is
 *     paused an emergency request hands its rows to the urgent lane instead of waiting.
 *
 * The emergency fan-out's own timing (`emitIntents`, inline groups) is pinned by the option (b)
 * tests (`fanout-*.test.ts`). The lane messages are captured (not delivered) so each test runs the
 * lanes itself.
 */

/** A bulk sender's batch: recorded, the sends left to the lanes. */
const deliverIntents = (tenantId: string, intents: NotificationIntent[]) =>
  record(tenantId, intents, new Date(), { lanes: true });

let A: World;
let B: World;
let lanes: { tenantId: string; lane: DispatchLane }[] = [];

beforeAll(async () => {
  A = await makeWorld("bda");
  B = await makeWorld("bdb");
}, 120_000);

const capture = () => {
  lanes = [];
  overrideDispatchPublisher(async (lane, m) => {
    lanes.push({ tenantId: m.tenantId, lane });
  });
};

afterEach(() => {
  overrideDispatchPublisher(null);
  overrideProviderRates(null);
  resetProviderLimits();
  dispatchHooks.beforeSend = async () => {};
  dispatchHooks.afterAttempt = () => {};
  dispatchHooks.providerCall = () => {};
  dispatchHooks.stage = () => {};
  dispatchHooks.group = () => {};
  overrideEmailSender(null);
  vi.restoreAllMocks();
});

/**
 * The academies answer as live (a pilot academy is live). An academy still in set-up mode sends
 * outside the inbox only to its staff, which iam answers per recipient (it has no bulk read).
 */
const asLive = () =>
  vi
    .spyOn(tenancy, "tenantSummaries")
    .mockResolvedValue({ tenants: [{ sandbox: false, setupMode: false }] } as never);

const people_ = (n: number) => Array.from({ length: n }, () => newPublicId("user"));

/** Give each user one push device in this academy (one statement). */
async function withDevices(w: World, users: readonly string[]) {
  const ids = `{${users.map((u) => fromPublicId("user", u)).join(",")}}`;
  await withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
    em.execute(
      `INSERT INTO push_devices (id, tenant_id, user_id, platform, token, created_at)
       SELECT gen_random_uuid(), ?::uuid, u, 'ios', 'ExponentPushToken[' || u::text || ']', now()
         FROM unnest(?::uuid[]) AS u`,
      [fromPublicId("tenant", w.tenantId), ids],
    ),
  );
}

/** Quiet hours off for these users (their own preference row). */
async function quietHoursOff(w: World, users: readonly string[]) {
  const ids = `{${users.map((u) => fromPublicId("user", u)).join(",")}}`;
  await withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
    em.execute(
      `INSERT INTO preferences (tenant_id, user_id, preference, updated_at)
       SELECT ?::uuid, u, '{"quietHours":{"enabled":false,"start":"22:00","end":"07:00"}}'::jsonb, now()
         FROM unnest(?::uuid[]) AS u
       ON CONFLICT (tenant_id, user_id) DO UPDATE SET preference = EXCLUDED.preference`,
      [fromPublicId("tenant", w.tenantId), ids],
    ),
  );
}

const emergency = (id: string, users: readonly string[]): NotificationIntent[] =>
  users.map(
    (u) =>
      ({
        category: "safeguarding",
        kind: "emergency_alert",
        dedupeKey: `emergency_alert:${id}:${u}`,
        recipientUserId: u,
        title: "Lightning — pitch closed",
        body: "Training is paused; athletes are inside the clubhouse.",
        createdAt: new Date().toISOString(),
        data: { broadcastId: id, requiresAck: true },
      }) as unknown as NotificationIntent,
  );

const announcement = (id: string, users: readonly string[]): NotificationIntent[] =>
  users.map(
    (u) =>
      ({
        category: "announcements",
        kind: "announcement",
        dedupeKey: `announcement:${id}:${u}`,
        recipientUserId: u,
        title: "Kit day",
        body: "New kit is ready at the front desk.",
        createdAt: new Date().toISOString(),
        channels: ["push"],
        data: { announcementId: id },
      }) as unknown as NotificationIntent,
  );

/** Delivery rows of one notification kind + data key, by channel and status. */
async function rowsOf(w: World, key: string, value: string, channel = "push") {
  return withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
    em.execute<{ status: string; n: number; attempts: number }[]>(
      `SELECT d.status, count(*)::int AS n, max(jsonb_array_length(d.attempts))::int AS attempts
         FROM deliveries d JOIN notifications n ON n.id = d.notification_id AND n.tenant_id = d.tenant_id
        WHERE n.data->>? = ? AND d.channel = ?
        GROUP BY d.status`,
      [key, value, channel],
    ),
  );
}

const count = (rows: { status: string; n: number }[], status: string) =>
  rows.find((r) => r.status === status)?.n ?? 0;

describe("batched intents (ACA-2242)", () => {
  it("the same intents twice, or one key twice in a batch: one inbox row and one send each", async () => {
    capture();
    const users = people_(10);
    await withDevices(A, users);
    const id = newPublicId("emergencyBroadcast");
    const once = emergency(id, users);
    const first = await deliverIntents(A.tenantId, [...once, once[0]!]);
    expect(first.filter((r) => !r.duplicate)).toHaveLength(10);
    const again = await deliverIntents(A.tenantId, once);
    expect(again.every((r) => r.duplicate && r.notificationId === null)).toBe(true);
    await drainLane(A.tenantId, "urgent");
    const push = await rowsOf(A, "broadcastId", id);
    expect(count(push, "sent")).toBe(10);
    expect(push.find((r) => r.status === "sent")?.attempts).toBe(1);
  }, 60_000);
});

describe("emergency first (CTO 1)", () => {
  it("safeguarding rows take priority 0 (push) and 1; bulk takes 8", () => {
    expect(deliveryPriority("safeguarding", "push")).toBe(0);
    expect(deliveryPriority("safeguarding", "email")).toBe(1);
    expect(deliveryPriority("payments", "email")).toBe(5);
    expect(deliveryPriority("announcements", "push")).toBe(8);
    expect(deliveryPriority("marketing", "email")).toBe(8);
  });

  it("an emergency emitted during a 1,200-recipient announcement is sent before the announcement finishes", async () => {
    capture();
    asLive();
    // The announcement's 1,200 pushes take about 4 s at this pace.
    overrideProviderRates({ expo: 300 });
    const crowd = people_(1_200);
    const families = people_(20);
    await withDevices(A, [...crowd, ...families]);
    // Announcements respect quiet hours; the run may be at night in the academy's zone.
    await quietHoursOff(A, crowd);
    const ann = newPublicId("announcement");
    await deliverIntents(A.tenantId, announcement(ann, crowd));
    expect(lanes).toContainEqual({ tenantId: A.tenantId, lane: "bulk" });
    const bulk = drainLane(A.tenantId, "bulk");
    await vi.waitFor(
      async () => expect(count(await rowsOf(A, "announcementId", ann), "sent")).toBeGreaterThan(50),
      { timeout: 30_000, interval: 50 },
    );
    // The emergency as `emitIntents` sends it: inside the request, in its reserved send slots.
    const alert = newPublicId("emergencyBroadcast");
    await record(A.tenantId, emergency(alert, families));
    // Every family has the emergency push while the announcement is still going out.
    expect(count(await rowsOf(A, "broadcastId", alert), "sent")).toBe(20);
    const meanwhile = await rowsOf(A, "announcementId", ann);
    expect(count(meanwhile, "queued") + count(meanwhile, "sending")).toBeGreaterThan(0);
    await bulk;
    await drainLane(A.tenantId, "bulk");
    expect(count(await rowsOf(A, "announcementId", ann), "sent")).toBe(1_200);
  }, 120_000);
});

describe("1,200-recipient emergency hand-off (ACA-2249)", () => {
  /*
   * As safety's hand-off sends an alert (services/care/safety/src/modules/emergency/listeners/emergency-handoff.listener.ts): the platform's
   * first chunk (`safety.emergency.firstChunkSize`, default 50), then `HANDOFF_CHUNK` (25) a call,
   * each call awaited before the next, each with `pushesOnlyInline`.
   */
  const FIRST_CHUNK = 50;
  const HANDOFF_CHUNK = 25;

  /** Give each user an email address (identity) and an active membership of this academy. */
  async function withAddresses(w: World, users: readonly string[]) {
    const ids = `{${users.map((u) => fromPublicId("user", u)).join(",")}}`;
    await identityDb.rawExec(
      `INSERT INTO "user" (id, name, email, "emailVerified")
       SELECT u, 'Guardian', 'aca2249-' || u::text || '@example.test', true
         FROM unnest($1::text::uuid[]) AS u`,
      ids,
    );
    await withTenant(await identityOrm(), { tenantID: w.tenantId }, (em) =>
      em.execute(
        `INSERT INTO memberships (id, tenant_id, user_id, status, created_at)
         SELECT gen_random_uuid(), ?::uuid, u, 'active', now() FROM unnest(?::uuid[]) AS u`,
        [fromPublicId("tenant", w.tenantId), ids],
      ),
    );
  }

  it("recipients with addresses, handed off 50 then 25 a call: every push within 30 s, the first within 10 s, each once", async () => {
    capture();
    asLive();
    const users = people_(1_200);
    await withDevices(A, users);
    await withAddresses(A, users);
    const id = newPublicId("emergencyBroadcast");
    const intents = emergency(id, users);
    // Time from Send to each push provider call, counted per delivery.
    const pushes = new Map<string, number>();
    const pushTimes: number[] = [];
    dispatchHooks.providerCall = (delivery, channel) => {
      if (channel !== "push") return;
      pushes.set(delivery, (pushes.get(delivery) ?? 0) + 1);
      pushTimes.push(performance.now());
    };
    // The work the hand-off does, counted (ACA-2630 r8): every call reads its recipients' contacts,
    // digits and multi-academy answers once for its chunk, never once per recipient, so the time
    // asserted below grows with the number of calls, not with recipients times a round trip.
    const reads = {
      contacts: vi.spyOn(identity, "contacts"),
      digits: vi.spyOn(settings, "memberDigitsInternal"),
      multiAcademy: vi.spyOn(identity, "multiAcademyMembers"),
    };
    // Where each call's time goes (ACA-2249, test-only stage timings), in ms summed over the calls.
    // The chunk stages run one after another (`other` is the hand-off's time outside them); the
    // reads, publishes and claim run alongside; the per-send stages are summed over the sends that
    // run at once, so they can add up to more than the time they took (a grouped push send reports
    // its mark and send transaction once per group).
    const stages: Record<string, number> = {};
    dispatchHooks.stage = (stage, ms) => {
      stages[stage] = (stages[stage] ?? 0) + ms;
    };
    // Grouped push sends (w2): how many, and how many rows each took on average.
    const groups = { count: 0, rows: 0 };
    dispatchHooks.group = (rows) => {
      groups.count += 1;
      groups.rows += rows;
    };
    let calls = 0;
    const t0 = performance.now();
    for (let from = 0, n = 0; from < intents.length; n++) {
      const chunk = intents.slice(from, from + (n === 0 ? FIRST_CHUNK : HANDOFF_CHUNK));
      const r = await record(A.tenantId, chunk, new Date(), { pushesOnlyInline: true });
      calls++;
      expect(r.filter((x) => !x.duplicate)).toHaveLength(chunk.length);
      from += chunk.length;
    }
    const handOffMs = performance.now() - t0;
    const readCalls = Object.fromEntries(
      Object.entries(reads).map(([k, spy]) => [k, spy.mock.calls.length]),
    );
    expect(calls).toBe(Math.ceil((1_200 - FIRST_CHUNK) / HANDOFF_CHUNK) + 1);
    for (const n of Object.values(readCalls)) expect(n).toBeLessThanOrEqual(calls);
    const push = await rowsOf(A, "broadcastId", id);
    expect(count(push, "sent")).toBe(1_200);
    expect(push.find((x) => x.status === "sent")?.attempts).toBe(1);
    expect(pushes.size).toBe(1_200);
    expect([...pushes.values()].every((n) => n === 1)).toBe(true);
    // No email went out inside the hand-off's calls: every one waits for the urgent lane.
    const email = await rowsOf(A, "broadcastId", id, "email");
    expect(count(email, "queued")).toBe(1_200);
    expect(lanes).toContainEqual({ tenantId: A.tenantId, lane: "urgent" });
    const firstMs = Math.min(...pushTimes) - t0;
    const allMs = Math.max(...pushTimes) - t0;
    const ms = (stage: string) => Math.round(stages[stage] ?? 0);
    const inCall = ["prepare", "inboxWrite", "dispatch", "tail", "wake"];
    const stageMs = {
      inboxWrite: ms("inboxWrite"),
      render: ms("render"),
      providerSend: ms("providerSend"),
      pacingWait: ms("pacingWait"),
      other: Math.round(handOffMs - inCall.reduce((sum, stage) => sum + (stages[stage] ?? 0), 0)),
      prepare: ms("prepare"),
      dispatch: ms("dispatch"),
      tail: ms("tail"),
      wake: ms("wake"),
      alongside: {
        realtime: ms("realtime"),
        reads: ms("reads"),
        claim: ms("claim"),
        readsWait: ms("readsWait"),
      },
      perSend: {
        slotWait: ms("slotWait"),
        mark: ms("mark"),
        sendTx: ms("sendTx"),
      },
      groups: {
        count: groups.count,
        avgSize: groups.count ? Math.round((groups.rows / groups.count) * 10) / 10 : 0,
      },
    };
    // Proof numbers for box 2's isolated run: stated bounds, asserted.
    console.info(
      `ACA-2249 load: 1,200 recipients in ${calls} hand-off calls, first push ${Math.round(firstMs)} ms, every push ${Math.round(allMs)} ms, hand-off ${Math.round(handOffMs)} ms, reads ${JSON.stringify(readCalls)}, stages ${JSON.stringify(stageMs)}`,
    );
    expect(firstMs).toBeLessThanOrEqual(10_000);
    expect(allMs).toBeLessThanOrEqual(30_000);
    // The urgent lane sends the emails; the email rate is raised here only so the test
    // doesn't sit two minutes at 10 / s. Nothing is left for the next test.
    overrideProviderRates({ resend: 1_000, ses: 1_000 });
    let more = true;
    while (more) more = (await drainLane(A.tenantId, "urgent")).more;
    const settled = await rowsOf(A, "broadcastId", id, "email");
    expect(count(settled, "queued") + count(settled, "sending")).toBe(0);
  }, 300_000);
});

describe("durable, exactly once (CTO 2, 3)", () => {
  it("a dispatcher killed half-way, then restarted, sends each message exactly once", async () => {
    capture();
    asLive();
    const users = people_(30);
    await withDevices(A, users);
    const id = newPublicId("emergencyBroadcast");
    await deliverIntents(A.tenantId, emergency(id, users));
    const attempts = new Map<string, number>();
    dispatchHooks.afterAttempt = (d) => attempts.set(d, (attempts.get(d) ?? 0) + 1);
    // The first run "dies" after ten sends: every send after that stops between claim and send.
    let started = 0;
    const hung: (() => void)[] = [];
    dispatchHooks.beforeSend = () => {
      started += 1;
      return started <= 10 ? Promise.resolve() : new Promise<void>((r) => hung.push(r));
    };
    const first = drainLane(A.tenantId, "urgent");
    // The ten sends before the "kill" commit on their own: wait for them, not just for the hang.
    await vi.waitFor(() => expect(hung.length).toBeGreaterThan(0), { timeout: 30_000 });
    await vi.waitFor(
      async () => expect(count(await rowsOf(A, "broadcastId", id), "sent")).toBe(10),
      { timeout: 30_000, interval: 100 },
    );
    // Restart after the dead run's lease ran out.
    dispatchHooks.beforeSend = async () => {};
    await withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
      em.execute(
        `UPDATE deliveries SET claimed_until = now() - interval '1 second' WHERE status = 'sending'`,
      ),
    );
    await drainLane(A.tenantId, "urgent");
    const push = await rowsOf(A, "broadcastId", id);
    expect(count(push, "sent")).toBe(30);
    expect(count(push, "failed") + count(push, "sending") + count(push, "queued")).toBe(0);
    // The dead run wakes up: its rows are already sent, so it sends nothing again.
    for (const r of hung) r();
    await first;
    expect([...attempts.values()].every((n) => n === 1)).toBe(true);
    expect(count(await rowsOf(A, "broadcastId", id), "sent")).toBe(30);
  }, 90_000);

  it("Send returns with the rows queued even when the lane can't be woken; the cron backstop sends them", async () => {
    overrideDispatchPublisher(async () => {
      throw new Error("pubsub unavailable");
    });
    const users = people_(12);
    await withDevices(A, users);
    const id = newPublicId("emergencyBroadcast");
    const r = await deliverIntents(A.tenantId, emergency(id, users));
    expect(r.filter((x) => !x.duplicate)).toHaveLength(12);
    expect(count(await rowsOf(A, "broadcastId", id), "queued")).toBe(12);
    await drainLane(A.tenantId, "urgent");
    expect(count(await rowsOf(A, "broadcastId", id), "sent")).toBe(12);
  }, 60_000);
});

describe("tenancy on the batched path (CTO 5)", () => {
  it("a batch scope answers for its own academy only", async () => {
    await withBatchScope(A.tenantId, async () => {
      expect(batchScope(A.tenantId)).toBeDefined();
      expect(batchScope(B.tenantId)).toBeUndefined();
    });
    expect(batchScope(A.tenantId)).toBeUndefined();
  });

  it("two academies batched at once: B's recipients never get A's message, branding or settings", async () => {
    capture();
    asLive();
    const branding = vi.spyOn(tenancy, "brandingFor");
    const set = vi.spyOn(settings, "effectiveInternal");
    // The same people belong to both academies.
    const users = people_(40);
    await withDevices(A, users);
    await withDevices(B, users);
    const idA = newPublicId("emergencyBroadcast");
    const idB = newPublicId("emergencyBroadcast");
    await Promise.all([
      deliverIntents(A.tenantId, emergency(idA, users)),
      deliverIntents(B.tenantId, emergency(idB, users)),
    ]);
    await Promise.all([drainLane(A.tenantId, "urgent"), drainLane(B.tenantId, "urgent")]);
    expect(count(await rowsOf(A, "broadcastId", idA), "sent")).toBe(40);
    expect(count(await rowsOf(B, "broadcastId", idB), "sent")).toBe(40);
    // Under RLS each academy holds only its own alert.
    expect(await rowsOf(A, "broadcastId", idB)).toEqual([]);
    expect(await rowsOf(B, "broadcastId", idA)).toEqual([]);
    const inboxB = await notifications.notifications(
      {},
      { authData: { ...B.family, userID: users[0]! } },
    );
    expect(inboxB.items.every((n) => n.data.broadcastId !== idA)).toBe(true);
    // Branding and settings are asked as each academy, never one for the other.
    for (const c of branding.mock.calls)
      expect([A.tenantId, B.tenantId]).toContain((c[0] as { tenantId: string }).tenantId);
    for (const c of set.mock.calls) {
      const as = (c[1] as { authData?: { tenantID?: string } } | undefined)?.authData?.tenantID;
      expect([A.tenantId, B.tenantId]).toContain(as);
    }
  }, 90_000);
});

describe("provider limits (CTO 4)", () => {
  it("a bulk email provider paused for 30 s (429, Retry-After) never holds an emergency push back (read-6)", async () => {
    capture();
    asLive();
    // Every recipient has an address, so each bulk email really waits on the email provider.
    vi.spyOn(identity, "contacts").mockImplementation(
      async (req: { userIds: string[] }) =>
        ({
          contacts: req.userIds.map((userId) => ({
            userId,
            email: `${userId}@bulk.example.test`,
            name: "Member",
            locale: "en",
            verifiedPhone: null,
          })),
        }) as never,
    );
    const emails: string[] = [];
    overrideEmailSender(async (input) => {
      emails.push(input.idempotencyKey);
      return { status: "sent", providerRef: `re_${emails.length}` };
    });
    // The email provider answered 429 with Retry-After 30 s: paused (whichever it is here).
    noteAnswer("resend", { status: "failed", error: "resend:http_429" }, 30);
    noteAnswer("ses", { status: "failed", error: "ses:Throttling" }, 30);
    expect(pausedFor("resend")).toBeGreaterThan(25_000);

    // Twelve bulk emails (more than the send slots) are claimed and wait on the paused provider.
    const crowd = people_(12);
    await quietHoursOff(A, crowd);
    const ann = newPublicId("announcement");
    await deliverIntents(
      A.tenantId,
      crowd.map(
        (u) =>
          ({
            category: "announcements",
            kind: "announcement",
            dedupeKey: `announcement:${ann}:${u}`,
            recipientUserId: u,
            title: "Kit day",
            body: "New kit is ready at the front desk.",
            createdAt: new Date().toISOString(),
            channels: ["email"],
            data: { announcementId: ann },
          }) as unknown as NotificationIntent,
      ),
    );
    const bulk = drainLane(A.tenantId, "bulk");
    await vi.waitFor(
      async () =>
        expect(count(await rowsOf(A, "announcementId", ann, "email"), "sending")).toBe(12),
      { timeout: 10_000, interval: 50 },
    );

    // Now the emergency.
    const family = people_(1);
    await withDevices(A, family);
    let firstPushAt: number | null = null;
    dispatchHooks.providerCall = (_delivery, channel) => {
      if (channel === "push" && firstPushAt === null) firstPushAt = performance.now();
    };
    const alert = newPublicId("emergencyBroadcast");
    const t0 = performance.now();
    // As `emitIntents` sends it (no `lanes`).
    await record(A.tenantId, emergency(alert, family));
    // A provider is paused: the request hands the rows to the lanes, it doesn't wait inline.
    expect(lanes).toContainEqual({ tenantId: A.tenantId, lane: "urgent" });
    const urgent = drainLane(A.tenantId, "urgent");
    await vi.waitFor(() => expect(firstPushAt).not.toBeNull(), { timeout: 10_000, interval: 20 });
    const firstMs = firstPushAt! - t0;
    console.info(`ACA-2242 bulk-paused first-dispatch: ${Math.round(firstMs)}`);
    expect(firstMs).toBeLessThanOrEqual(10_000);
    // The push is out while the bulk emails are still held by the pause. `providerCall` fires as
    // the provider is called, before the row's outcome commits: wait for that commit, then check
    // the pause still holds and no bulk email has gone.
    await vi.waitFor(
      async () => expect(count(await rowsOf(A, "broadcastId", alert), "sent")).toBe(1),
      { timeout: 10_000, interval: 20 },
    );
    expect(pausedFor("resend")).toBeGreaterThan(0);
    expect(emails).toEqual([]);

    // When the pause ends, every bulk email goes out once.
    await Promise.all([bulk, urgent]);
    await drainLane(A.tenantId, "bulk");
    expect(count(await rowsOf(A, "announcementId", ann, "email"), "sent")).toBe(12);
    expect(new Set(emails).size).toBe(emails.length);
  }, 120_000);

  it("tokens are spaced to the provider's rate", async () => {
    const t0 = Date.now();
    for (let i = 0; i < 6; i++) await takeToken("resend", 20);
    // Six tokens at 20 / s: at least five gaps of 50 ms.
    expect(Date.now() - t0).toBeGreaterThanOrEqual(240);
  });

  it("429, throttling and 5xx pause the provider; Retry-After is honoured; success clears it", () => {
    for (const e of [
      "resend:rate_limit_exceeded",
      "resend:http_429",
      "ses:Throttling:Maximum sending rate exceeded",
      "expo:TOO_MANY_REQUESTS",
      "twilio:20429",
      "resend:http_503",
      "429",
    ])
      expect(isBackpressure(e)).toBe(true);
    for (const e of ["resend:validation_error", "suppressed: bounce", "twilio:21211", null])
      expect(isBackpressure(e)).toBe(false);
    noteAnswer("ses", { status: "failed", error: "ses:Throttling" });
    expect(pausedFor("ses")).toBeGreaterThan(500);
    noteAnswer("ses", { status: "failed", error: "ses:Throttling" });
    expect(pausedFor("ses")).toBeGreaterThan(1_500);
    noteAnswer("resend", { status: "failed", error: "resend:http_429" }, 7);
    expect(pausedFor("resend")).toBeGreaterThan(6_000);
    noteAnswer("expo", { status: "failed", error: "expo:TOO_MANY_REQUESTS" });
    noteAnswer("expo", { status: "sent" });
    noteAnswer("expo", { status: "failed", error: "expo:TOO_MANY_REQUESTS" });
    // The strikes were cleared by the success: back to the first pause, not doubled.
    expect(pausedFor("expo")).toBeLessThanOrEqual(1_000);
  });
});
