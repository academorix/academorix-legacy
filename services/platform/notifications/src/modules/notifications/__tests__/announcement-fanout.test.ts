import { notificationIntent } from "@academorix/domain";
import { fromPublicId, newPublicId, tryFromPublicId, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { APIError } from "encore.dev/api";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { iam, identity, notifications } from "~encore/clients";

import { makeWorld, type World } from "../../../../../../pay/commerce/src/__tests__/test-world";
import { idem, testSlug } from "#lib/testing";
import { getOrm as iamOrm } from "../../../../../iam/src/database/orm";
import {
  fanOutBatch,
  overrideFanoutPublisher,
  releaseDueAnnouncements,
  runDeliveryCycle,
  sweepStuckAnnouncements,
} from "../listeners/announcement-fanout.listener";
import { overrideEmailSender, type EmailInput } from "../services/channels.service";
import {
  deliverIntent,
  dispatchDue,
  reapInterruptedDeliveries,
  sendingStuckMinutes,
} from "../services/core.service";
import { AnnouncementRow, DeliveryRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import type * as AuditPublish from "../functions/audit-publish.function";

// The audit rows the notifications service publishes are captured (and still published).
const audits: { action: string; target: { id: string } }[] = [];
vi.mock("../functions/audit-publish.function", async (orig) => {
  const m = await orig<typeof AuditPublish>();
  return {
    ...m,
    recordAudit: vi.fn(async (...args: Parameters<typeof m.recordAudit>) => {
      audits.push(args[2] as never);
      await m.recordAudit(...args);
    }),
  };
});

/*
 * ACA-2120: announcements fan out in the background. The endpoint records the announcement and
 * answers at once; the `announcement-fanout` subscription sends each batch, idempotent per
 * recipient × channel; progress and failures read from the inbox rows and the delivery log;
 * scheduled ones go through the same path.
 */

let W: World;
/** A guardian with an email address in identity, so email is really attempted. */
let parent: string;

beforeAll(async () => {
  W = await makeWorld("ann-fanout");
  parent = (
    await identity.createUser({
      email: `${testSlug("fanout")}@example.test`,
      name: "Robin Parent",
      password: null,
      givenName: "Robin",
      familyName: "Parent",
    })
  ).userId;
  await identity.addMembership({
    userId: W.family.userID,
    tenantId: W.tenantId,
    personas: ["family"],
    requireVerified: false,
  });
  for (const userId of [W.family.userID, parent]) {
    if (userId === parent)
      await identity.addMembership({
        userId,
        tenantId: W.tenantId,
        personas: ["family"],
        requireVerified: false,
      });
    await iam.createGrant(
      { idempotencyKey: idem(), subjectUserId: userId, role: "guardian", scopeId: W.rootScopeId },
      { authData: W.owner },
    );
  }
  // Quiet hours are 22:00-07:00 in the academy's zone by default, and an announcement's email is
  // deferred inside them (queued for 07:00). The tests below read what the email send did, so they
  // must not depend on the hour they run at: this academy has quiet hours off.
  await notifications.updateNotificationDefaults(
    {
      idempotencyKey: idem(),
      quietHours: { enabled: false, start: "22:00", end: "07:00" },
    },
    { authData: W.owner },
  );
}, 120_000);

const inTenant = async <T>(tenantId: string, fn: (em: EntityManager) => Promise<T>) =>
  withTenant(await getOrm(), { tenantID: tenantId }, fn);

/** Inbox rows and delivery rows per recipient × channel for one announcement. */
async function sends(tenantId: string, announcementId: string) {
  return inTenant(tenantId, async (em) => {
    const inbox = await em.execute<{ u: string; n: number }[]>(
      `SELECT recipient_user_id::text AS u, count(*)::int AS n FROM notifications
        WHERE category = 'announcements' AND data->>'announcementId' = ? GROUP BY 1`,
      [announcementId],
    );
    const deliveries = await em.execute<{ u: string; channel: string; n: number }[]>(
      `SELECT d.recipient_user_id::text AS u, d.channel, count(*)::int AS n
         FROM deliveries d JOIN notifications n ON n.id = d.notification_id
        WHERE n.data->>'announcementId' = ? GROUP BY 1, 2`,
      [announcementId],
    );
    return { inbox, deliveries };
  });
}

async function statusOf(tenantId: string, id: string) {
  return inTenant(
    tenantId,
    async (em) => (await em.findOne(AnnouncementRow, { id: id as never }))!.status,
  );
}

/** Records a `sending` announcement as the endpoint does, without publishing: tests drive the handler. */
async function seedAnnouncement(
  users: string[],
  extra: { status?: string; sendingSince?: Date } = {},
): Promise<string> {
  const id = newPublicId("announcement");
  await inTenant(W.tenantId, async (em) => {
    em.create(AnnouncementRow, {
      id,
      tenantId: W.tenantId as never,
      audience: { scopeIds: [], teamIds: [], personas: ["guardian"] },
      channels: ["in_app", "email"],
      title: "Pitch closed",
      body: "The pitch is closed today.",
      translations: {},
      pinned: false,
      sendAt: new Date(),
      status: extra.status ?? "sending",
      recipients: users.length,
      recipientIds: users.map((u) => fromPublicId("user", u)),
      audienceLabel: "Guardians",
      createdBy: W.owner.userID as never,
      createdAt: new Date(),
      sendingSince: extra.sendingSince ?? new Date(),
    });
    await em.flush();
  });
  return id;
}

const batch = (announcementId: string, to: number, from = 0) => ({
  version: 1 as const,
  tenantId: W.tenantId,
  announcementId,
  from,
  to,
});

describe("announcement fan-out (ACA-2120)", () => {
  it("a redelivered fan-out message sends nothing twice", async () => {
    const emails: EmailInput[] = [];
    overrideEmailSender(async (i) => {
      emails.push(i);
      return { status: "sent", providerRef: `re_${emails.length}` };
    });
    try {
      // Recorded as the endpoint records it, without publishing: this test drives the handler.
      const users = [parent, newPublicId("user"), newPublicId("user"), newPublicId("user")];
      const id = await seedAnnouncement(users);
      const msg = {
        version: 1 as const,
        tenantId: W.tenantId,
        announcementId: id,
        from: 0,
        to: users.length,
      };
      // Twice at once (an ack deadline passed while the first still ran), then once more.
      const [a, b] = await Promise.all([fanOutBatch(msg), fanOutBatch(msg)]);
      expect(a.failed + b.failed).toBe(0);
      const again = await fanOutBatch(msg);
      expect(again).toEqual({ sent: 0, already: users.length, failed: 0, lost: 0 });

      const s = await sends(W.tenantId, id);
      expect(s.inbox).toHaveLength(users.length);
      for (const r of s.inbox) expect(r.n).toBe(1);
      expect(s.deliveries.length).toBeGreaterThan(0);
      for (const r of s.deliveries) expect(r.n, `${r.u} ${r.channel}`).toBe(1);
      // The parent's email went out exactly once; the others have no address (bounced, unsent).
      expect(emails.filter((e) => String(e.to).includes("@example.test"))).toHaveLength(1);
      // One email at most per recipient, however many times the batch ran.
      const perAddress = new Map<string, number>();
      for (const e of emails) perAddress.set(String(e.to), (perAddress.get(String(e.to)) ?? 0) + 1);
      for (const n of perAddress.values()) expect(n).toBe(1);
      expect(await statusOf(W.tenantId, id)).toBe("sent");
    } finally {
      overrideEmailSender(null);
    }
  }, 120_000);

  it("a failed recipient shows in the delivery log and in the progress", async () => {
    overrideEmailSender(async () => ({ status: "failed", error: "test:provider_down" }));
    try {
      const r = await notifications.sendAnnouncement(
        {
          idempotencyKey: idem(),
          audience: { scopeIds: [], teamIds: [], personas: ["guardian"] },
          channels: ["in_app", "email"],
          title: "Kit collection",
          body: "Collect the new kit on Saturday.",
          sendAt: null,
        },
        { authData: W.owner },
      );
      expect(r.status).toBe("sending");
      await vi.waitFor(
        async () => {
          const log = await notifications.adminDeliveryLog(
            { status: "failed", category: "announcements", limit: 100 },
            { authData: W.owner },
          );
          const row = log.items.find(
            (x) =>
              x.recipientUserId === parent && x.channel === "email" && x.title === "Kit collection",
          );
          expect(row?.lastError).toBe("test:provider_down");
        },
        { timeout: 90_000, interval: 250 },
      );
      const feed = await notifications.announcements({ authData: W.owner });
      const mine = feed.items.find((x) => x.id === r.announcementId)!;
      expect(mine.progress?.failed).toBeGreaterThanOrEqual(1);
      // Families see no progress.
      const family = await notifications.announcements({ authData: W.family });
      expect(family.items.find((x) => x.id === r.announcementId)?.progress).toBeNull();
    } finally {
      overrideEmailSender(null);
    }
  }, 120_000);

  it("a scheduled send is released by the cron through the same background path", async () => {
    const r = await notifications.sendAnnouncement(
      {
        idempotencyKey: idem(),
        audience: { scopeIds: [], teamIds: [], personas: ["guardian"] },
        channels: ["in_app"],
        title: "Scheduled fan-out",
        body: "This was scheduled.",
        sendAt: new Date(Date.now() + 86_400_000).toISOString(),
      },
      { authData: W.owner },
    );
    expect(r.status).toBe("scheduled");
    // Not due yet: the cron leaves it.
    expect(await releaseDueAnnouncements(W.tenantId)).toBe(0);
    // Its time comes.
    await inTenant(W.tenantId, (em) =>
      em.execute(
        `UPDATE announcements SET send_at = now() - interval '1 minute' WHERE id = ?::uuid`,
        [fromPublicId("announcement", r.announcementId)],
      ),
    );
    expect(await releaseDueAnnouncements(W.tenantId)).toBe(1);
    expect(["sending", "sent"]).toContain(await statusOf(W.tenantId, r.announcementId));
    await vi.waitFor(
      async () => {
        const inbox = await notifications.notifications(
          { category: "announcements" },
          { authData: W.family },
        );
        expect(inbox.items.some((n) => n.data.announcementId === r.announcementId)).toBe(true);
        expect(await statusOf(W.tenantId, r.announcementId)).toBe("sent");
      },
      { timeout: 60_000, interval: 250 },
    );
    // Released once: a second run finds nothing due.
    expect(await releaseDueAnnouncements(W.tenantId)).toBe(0);
  }, 120_000);

  it("a 500-recipient send answers in under 2 s and every recipient gets it once", async () => {
    const big = await makeWorld("ann-fanout-500");
    // 500 guardians on the academy root, written straight into iam (the audience reads grants);
    // millisecond times, as iam writes them, so its cursor pages through all of them.
    const ids = Array.from({ length: 500 }, () => fromPublicId("grant", newPublicId("grant")));
    const users = Array.from({ length: 500 }, () => fromPublicId("user", newPublicId("user")));
    await withTenant(await iamOrm(), { tenantID: big.tenantId }, (em) =>
      em.execute(
        `INSERT INTO grants (id, tenant_id, scope_id, scope_path, subject_user_id, role, created_at, updated_at)
         SELECT g, NULLIF(current_setting('app.tenant_id', true), '')::uuid, ?::uuid, ?::ltree, u, 'guardian', at, at
           FROM unnest(?::uuid[], ?::uuid[]) WITH ORDINALITY AS t(g, u, o),
                LATERAL (SELECT date_trunc('milliseconds', now()) - o * interval '1 millisecond' AS at) x`,
        [
          fromPublicId("scope", big.rootScopeId),
          big.rootPath,
          `{${ids.join(",")}}`,
          `{${users.join(",")}}`,
        ],
      ),
    );
    const started = performance.now();
    const r = await notifications.sendAnnouncement(
      {
        idempotencyKey: idem(),
        audience: { scopeIds: [], teamIds: [], personas: ["guardian"] },
        channels: ["in_app"],
        title: "Season opener",
        body: "The season opens on Saturday.",
        sendAt: null,
      },
      { authData: big.owner },
    );
    const ms = performance.now() - started;
    console.info(`ACA-2120: 500-recipient send answered in ${Math.round(ms)} ms`);
    expect(ms).toBeLessThan(2_000);
    expect(r.status).toBe("sending");
    expect(r.recipients).toBeGreaterThanOrEqual(500);

    await vi.waitFor(
      async () => {
        const feed = await notifications.announcements({ authData: big.owner });
        const mine = feed.items.find((x) => x.id === r.announcementId)!;
        expect(mine.progress?.handled).toBe(r.recipients);
        expect(mine.status).toBe("sent");
      },
      { timeout: 420_000, interval: 1_000 },
    );
    const s = await sends(big.tenantId, r.announcementId);
    expect(s.inbox).toHaveLength(r.recipients);
    for (const x of s.inbox) expect(x.n).toBe(1);
    for (const x of s.deliveries) expect(x.n).toBe(1);
    // Notifications delivers one recipient at a time (about 0.2 s each), two batches at once:
    // the wait is long on purpose, not a stall.
  }, 480_000);
});

const ownerFeedRow = async (id: string) =>
  (await notifications.announcements({ authData: W.owner })).items.find((x) => x.id === id);

describe("announcement create is idempotent under concurrency (ACA-2120 rework)", () => {
  it("two concurrent creates with one key make one announcement and one send per recipient", async () => {
    const emails: EmailInput[] = [];
    overrideEmailSender(async (i) => {
      emails.push(i);
      return { status: "sent", providerRef: `dup_${emails.length}` };
    });
    try {
      const req = {
        idempotencyKey: idem(),
        audience: { scopeIds: [], teamIds: [], personas: ["guardian" as const] },
        channels: ["in_app", "email"],
        title: "Double submit",
        body: "Pressed twice at once.",
        sendAt: null,
      };
      const [a, b] = await Promise.all([
        notifications.sendAnnouncement(req, { authData: W.owner }),
        notifications.sendAnnouncement(req, { authData: W.owner }),
      ]);
      expect(a.announcementId).toBe(b.announcementId);
      // One request created the row; the other only reported it: one audit row, not two.
      expect(
        audits.filter((x) => x.action === "announcement.sent" && x.target.id === a.announcementId),
      ).toHaveLength(1);
      const rows = await inTenant(W.tenantId, (em) =>
        em.execute<{ n: number }[]>(
          `SELECT count(*)::int AS n FROM announcements WHERE idempotency_key = ?`,
          [req.idempotencyKey],
        ),
      );
      expect(rows[0]!.n).toBe(1);
      await vi.waitFor(
        async () => expect(await statusOf(W.tenantId, a.announcementId)).toBe("sent"),
        {
          timeout: 90_000,
          interval: 250,
        },
      );
      const s = await sends(W.tenantId, a.announcementId);
      expect(s.inbox.length).toBeGreaterThanOrEqual(2);
      for (const r of s.inbox) expect(r.n, r.u).toBe(1);
      for (const r of s.deliveries) expect(r.n, `${r.u} ${r.channel}`).toBe(1);
      expect(emails.filter((e) => String(e.to).includes("@example.test"))).toHaveLength(1);
    } finally {
      overrideEmailSender(null);
    }
  }, 120_000);
});

describe("releasing a scheduled announcement (ACA-2120 rework)", () => {
  const scheduledDue = async () => {
    const r = await notifications.sendAnnouncement(
      {
        idempotencyKey: idem(),
        audience: { scopeIds: [], teamIds: [], personas: ["guardian"] },
        channels: ["in_app"],
        title: "Release order",
        body: "Released by the cron.",
        sendAt: new Date(Date.now() + 86_400_000).toISOString(),
      },
      { authData: W.owner },
    );
    await inTenant(W.tenantId, (em) =>
      em.execute(
        `UPDATE announcements SET send_at = now() - interval '1 minute' WHERE id = ?::uuid`,
        [fromPublicId("announcement", r.announcementId)],
      ),
    );
    return r.announcementId;
  };

  it("sets sending before it publishes, and undoes it when the publish fails", async () => {
    const id = await scheduledDue();
    let seenAtPublish: string | null = null;
    overrideFanoutPublisher(async (m) => {
      seenAtPublish = await statusOf(W.tenantId, m.announcementId);
      throw new Error("bus down");
    });
    try {
      expect(await releaseDueAnnouncements(W.tenantId)).toBe(0);
    } finally {
      overrideFanoutPublisher(null);
    }
    expect(seenAtPublish).toBe("sending");
    expect(await statusOf(W.tenantId, id)).toBe("scheduled");
    const [since] = await inTenant(W.tenantId, (em) =>
      em.execute<{ s: Date | null }[]>(
        `SELECT sending_since AS s FROM announcements WHERE id = ?::uuid`,
        [fromPublicId("announcement", id)],
      ),
    );
    expect(since!.s).toBeNull();
    // The next run (the bus is back) releases it.
    expect(await releaseDueAnnouncements(W.tenantId)).toBe(1);
    await vi.waitFor(async () => expect(await statusOf(W.tenantId, id)).toBe("sent"), {
      timeout: 60_000,
      interval: 250,
    });
  }, 120_000);

  it("a batch that finishes before the publish returns still completes the announcement", async () => {
    const id = await scheduledDue();
    // The fastest possible batch: it runs to the end inside the publish call itself.
    overrideFanoutPublisher(async (m) => {
      await fanOutBatch(m);
    });
    try {
      expect(await releaseDueAnnouncements(W.tenantId)).toBe(1);
    } finally {
      overrideFanoutPublisher(null);
    }
    expect(await statusOf(W.tenantId, id)).toBe("sent");
  }, 120_000);
});

describe("a recipient is never silently lost (ACA-2120 rework)", () => {
  const failFor = (bad: string, err: unknown) =>
    ((tenantId, intent, now) =>
      intent.recipientUserId === bad
        ? Promise.reject(err)
        : deliverIntent(tenantId, intent, now)) as typeof deliverIntent;

  it("on the final attempt a failing recipient gets a failed delivery row and the status says so", async () => {
    const users = [parent, newPublicId("user"), newPublicId("user")];
    const bad = users[1]!;
    const id = await seedAnnouncement(users);
    const deliver = failFor(bad, new Error("select secret from orm internals"));
    // Not the final attempt: the batch throws so Pub/Sub retries it; nothing is recorded yet.
    await expect(fanOutBatch(batch(id, 3), { deliver })).rejects.toThrow(/1 of/);
    expect(await statusOf(W.tenantId, id)).toBe("sending");
    // The final attempt: recorded, not thrown.
    const r = await fanOutBatch(batch(id, 3), { deliver, final: true });
    expect(r).toMatchObject({ failed: 0, lost: 1 });
    expect(await statusOf(W.tenantId, id)).toBe("sent_with_failures");
    const log = await notifications.adminDeliveryLog(
      { status: "failed", category: "announcements", limit: 100 },
      { authData: W.owner },
    );
    const row = log.items.find((x) => x.recipientUserId === bad && x.title === "Pitch closed");
    expect(row?.lastError).toBe("Error"); // the error name, never the message text
    const mine = await ownerFeedRow(id);
    expect(mine?.status).toBe("sent_with_failures");
    // The lost one, plus the recipient with no address (bounced).
    expect(mine?.progress).toMatchObject({ recipients: 3, handled: 3, failed: 2 });
    // A late redelivery sends nothing and adds nothing.
    expect(await fanOutBatch(batch(id, 3), { deliver, final: true })).toMatchObject({
      sent: 0,
      already: 3,
      lost: 0,
    });
  }, 120_000);

  it("a permanent error is recorded straight away, without waiting for the last retry", async () => {
    const users = [parent, newPublicId("user")];
    const id = await seedAnnouncement(users);
    const r = await fanOutBatch(batch(id, 2), {
      deliver: failFor(users[1]!, APIError.invalidArgument("not a recipient")),
    });
    expect(r).toMatchObject({ failed: 0, lost: 1 });
    expect(await statusOf(W.tenantId, id)).toBe("sent_with_failures");
  }, 120_000);

  it("the sweeper gives up an announcement still sending 30 minutes after its last batch", async () => {
    const users = [parent, newPublicId("user"), newPublicId("user")];
    const id = await seedAnnouncement(users, { sendingSince: new Date() });
    // One batch ran (one inbox row); the other two recipients never got one.
    await fanOutBatch(batch(id, 1));
    expect(await statusOf(W.tenantId, id)).toBe("sending");
    // Fresh: not stuck yet.
    expect(await sweepStuckAnnouncements(W.tenantId)).toBe(0);
    expect(await statusOf(W.tenantId, id)).toBe("sending");
    // 31 minutes on: given up, the two missing recipients counted as failures.
    expect(
      await sweepStuckAnnouncements(W.tenantId, new Date(Date.now() + 31 * 60_000)),
    ).toBeGreaterThanOrEqual(1);
    expect(await statusOf(W.tenantId, id)).toBe("sent_with_failures");
    const mine = await ownerFeedRow(id);
    expect(mine?.progress).toMatchObject({ recipients: 3, handled: 3, failed: 2 });
    const log = await notifications.adminDeliveryLog(
      { status: "failed", category: "announcements", limit: 100 },
      { authData: W.owner },
    );
    expect(
      log.items.filter((x) => x.title === "Pitch closed" && x.lastError === "fanout_timeout")
        .length,
    ).toBeGreaterThanOrEqual(2);
    // Done once: a second sweep leaves it as it is.
    await sweepStuckAnnouncements(W.tenantId, new Date(Date.now() + 31 * 60_000));
    expect((await ownerFeedRow(id))?.progress?.failed).toBe(2);
  }, 120_000);

  it("the sweeper leaves one whose newest inbox row is recent", async () => {
    const users = [parent, newPublicId("user")];
    const id = await seedAnnouncement(users, { sendingSince: new Date(Date.now() - 40 * 60_000) });
    await fanOutBatch(batch(id, 1)); // a batch just ran
    expect(await sweepStuckAnnouncements(W.tenantId)).toBe(0);
    expect(await statusOf(W.tenantId, id)).toBe("sending");
  }, 120_000);

  it("a long-queued announcement whose batches keep starting is not swept", async () => {
    // Released 40 minutes ago; with a large audience behind two batches at a time, its later
    // batches only start now. No inbox row exists yet, so only the batch heartbeat shows progress.
    const users = [parent, newPublicId("user")];
    const id = await seedAnnouncement(users, { sendingSince: new Date(Date.now() - 40 * 60_000) });
    // Control: with no batch ever started, 40 minutes on is stuck.
    expect(await sweepStuckAnnouncements(W.tenantId)).toBeGreaterThanOrEqual(1);
    expect(await statusOf(W.tenantId, id)).toBe("sent_with_failures");
    const queued = await seedAnnouncement(users, {
      sendingSince: new Date(Date.now() - 40 * 60_000),
    });
    // A batch starts (here one that sends to nobody, so it writes no inbox row).
    await fanOutBatch(batch(queued, 0));
    const [row] = await inTenant(W.tenantId, (em) =>
      em.execute<{ n: number }[]>(
        `SELECT count(*)::int AS n FROM notifications
          WHERE category = 'announcements' AND data->>'announcementId' = ?`,
        [queued],
      ),
    );
    expect(row!.n).toBe(0);
    expect(await sweepStuckAnnouncements(W.tenantId)).toBe(0);
    expect(await statusOf(W.tenantId, queued)).toBe("sending");
    // Once its batches stop starting for 30 minutes, it is given up like any other.
    expect(
      await sweepStuckAnnouncements(W.tenantId, new Date(Date.now() + 31 * 60_000)),
    ).toBeGreaterThanOrEqual(1);
    expect(await statusOf(W.tenantId, queued)).toBe("sent_with_failures");
    expect(await statusOf(W.tenantId, id)).toBe("sent_with_failures");
  }, 120_000);
});

describe("a lost recipient is never retried into an empty message (ACA-2120 reader 2)", () => {
  /** The family guardian was never reached: a placeholder inbox row and one failed delivery. */
  async function lostFamilyRecipient() {
    const id = await seedAnnouncement([W.family.userID]);
    const r = await fanOutBatch(batch(id, 1), {
      deliver: () => Promise.reject(APIError.invalidArgument("refused")),
    });
    expect(r).toMatchObject({ sent: 0, lost: 1 });
    const log = await notifications.adminDeliveryLog(
      { status: "failed", category: "announcements", limit: 100 },
      { authData: W.owner },
    );
    const row = log.items.find(
      (x) => x.recipientUserId === W.family.userID && x.kind === "announcement_lost",
    );
    expect(row).toBeDefined();
    return { id, row: row! };
  }

  const deliveryRow = (deliveryId: string) =>
    inTenant(W.tenantId, async (em) => {
      const [d] = await em.execute<
        { status: string; attempts: unknown[]; in_inbox: boolean; body: string }[]
      >(
        `SELECT d.status, d.attempts, n.in_inbox, n.body FROM deliveries d
           JOIN notifications n ON n.id = d.notification_id WHERE d.id = ?::uuid`,
        [fromPublicId("delivery", deliveryId)],
      );
      return d!;
    });

  it("the log offers no Retry, the server refuses it, and no provider is called", async () => {
    const calls: EmailInput[] = [];
    overrideEmailSender(async (i) => {
      calls.push(i);
      return { status: "sent", providerRef: "lost_retry" };
    });
    try {
      const { row } = await lostFamilyRecipient();
      expect(row.status).toBe("failed");
      expect(row.canRetry).toBe(false); // the server decides: the console shows no Retry
      const err = await notifications
        .retryDelivery({ idempotencyKey: idem(), id: row.id }, { authData: W.owner })
        .then(
          () => null,
          (e: unknown) => e as APIError,
        );
      expect(err?.code).toBe("failed_precondition");
      expect(err?.message).toBe(
        "This recipient was never reached. Send the announcement to them again.",
      );
      // Defence in depth: even a direct dispatch of that row sends nothing on any channel.
      expect(await dispatchDue(W.tenantId, { deliveryId: row.id })).toBe(0);
      expect(calls).toHaveLength(0);
      // The row is exactly as it was: still failed, still hidden from the inbox, still empty,
      // never a false "sent".
      const after = await deliveryRow(row.id);
      expect(after).toMatchObject({ status: "failed", in_inbox: false, body: "" });
      expect(after.attempts).toHaveLength(1);
      const log = await notifications.adminDeliveryLog(
        { category: "announcements", limit: 100 },
        { authData: W.owner },
      );
      const again = log.items.find((x) => x.id === row.id)!;
      expect(again.status).toBe("failed");
      expect(again.canRetry).toBe(false);
    } finally {
      overrideEmailSender(null);
    }
  }, 120_000);

  it("a placeholder row never appears in the member's inbox feed or counts", async () => {
    const { id } = await lostFamilyRecipient();
    const inbox = await notifications.notifications({ limit: 100 }, { authData: W.family });
    expect(inbox.items.some((x) => x.kind === "announcement_lost")).toBe(false);
    expect(inbox.items.some((x) => x.data.announcementId === id)).toBe(false);
    const archived = await notifications.notifications(
      { folder: "archived", limit: 100 },
      { authData: W.family },
    );
    expect(archived.items.some((x) => x.data.announcementId === id)).toBe(false);
    // The announcement itself still lands in the delivery log's progress as a failure.
    expect((await ownerFeedRow(id))?.progress).toMatchObject({
      recipients: 1,
      handled: 1,
      failed: 1,
    });
  }, 120_000);
});

describe("the deliveries cron isolates its steps (ACA-2120 reader 2)", () => {
  it("one failing step never stops the others, dispatch above all", async () => {
    for (const failing of ["release", "sweep", "reap", "dispatch"] as const) {
      const ran: string[] = [];
      const step = (name: string, n: number) => async () => {
        ran.push(name);
        if (name === failing) throw new Error("select secret from tenants");
        return n;
      };
      const r = await runDeliveryCycle(W.tenantId, {
        release: step("release", 2),
        sweep: step("sweep", 3),
        reap: step("reap", 4),
        dispatch: step("dispatch", 5),
      });
      expect(ran, failing).toEqual(["release", "sweep", "reap", "dispatch"]);
      expect(r).toEqual({
        announcements: failing === "release" ? 0 : 2,
        attempted: failing === "dispatch" ? 0 : 5,
      });
    }
  });
});

describe("dispatchDue commits each row alone and marks it sending first (ACA-2120 rework)", () => {
  // `dispatchDue(tenant)` sends every email row that is due in the academy. The earlier tests leave
  // some (a failed send is due again a minute later, a deferred one at 07:00), so each test here
  // starts from a clean slate and counts only its own rows.
  beforeEach(async () => {
    await inTenant(W.tenantId, (em) =>
      em.execute(
        `UPDATE deliveries SET status = 'skipped', next_retry_at = NULL, last_error = 'test: parked'
          WHERE channel = 'email' AND status IN ('queued', 'sending', 'failed')`,
      ),
    );
  });

  /** Three queued email deliveries to the parent, each on its own notification. */
  async function queueThree(): Promise<string[]> {
    const ids: string[] = [];
    for (let i = 0; i < 3; i++) {
      const r = await deliverIntent(
        W.tenantId,
        notificationIntent("announcements", "announcement", {
          dedupeKey: `dispatch:${testSlug("d")}:${i}`,
          recipientUserId: parent,
          title: `Dispatch ${i}`,
          body: "Queued for email.",
          createdAt: new Date().toISOString(),
          channels: ["in_app"],
          data: { announcementId: newPublicId("announcement") },
        }),
      );
      await inTenant(W.tenantId, async (em) => {
        em.create(DeliveryRow, {
          id: newPublicId("delivery"),
          tenantId: W.tenantId as never,
          notificationId: r.notificationId as never,
          recipientUserId: parent as never,
          channel: "email",
          mode: "instant",
          status: "queued",
          attempts: [],
          providerRef: null,
          sendAt: new Date(Date.now() - 1_000),
          nextRetryAt: null,
          lastError: null,
          createdAt: new Date(),
          updatedAt: new Date(),
        });
        await em.flush();
      });
      ids.push(r.notificationId!);
    }
    return ids;
  }

  const statuses = (notificationIds: string[]) =>
    inTenant(W.tenantId, (em) =>
      em.execute<
        { id: string; status: string; last_error: string | null; next_retry_at: Date | null }[]
      >(
        `SELECT id::text AS id, status, last_error, next_retry_at FROM deliveries
          WHERE channel = 'email' AND notification_id = ANY(?::uuid[])`,
        [`{${notificationIds.map((n) => fromPublicId("notification", n)).join(",")}}`],
      ),
    );

  it("the row is sending during the provider call, a throw fails only that row, and two dispatchers send each row once", async () => {
    const notes = await queueThree();
    // ACA-2186: dispatchDue sends every queued delivery of this test academy, so a row another
    // test left queued is sent here too. Judge by delivery id (the sender's idempotency key),
    // not by a global call count: each of OUR three rows is sent exactly once, and no row at all
    // is sent twice by the two dispatchers.
    const ours = new Set((await statuses(notes)).map((r) => r.id));
    expect(ours.size).toBe(3);
    /** Every delivery id the provider was called for, one entry per call. */
    const sent: string[] = [];
    let ourCalls = 0;
    const sendingAtCall: number[] = [];
    overrideEmailSender(async (input) => {
      // A digest key is not a delivery id: it is never one of ours and is not recorded.
      const id = tryFromPublicId("delivery", input.idempotencyKey);
      if (id) sent.push(id);
      if (!id || !ours.has(id)) return { status: "sent", providerRef: `other_${sent.length}` };
      ourCalls++;
      const mine = ourCalls;
      const [n] = await inTenant(W.tenantId, (em) =>
        em.execute<{ n: number }[]>(
          `SELECT count(*)::int AS n FROM deliveries WHERE status = 'sending' AND channel = 'email'`,
        ),
      );
      sendingAtCall.push(n!.n);
      if (mine === 2) throw new Error("provider exploded: select 1");
      return { status: "sent", providerRef: `dd_${mine}` };
    });
    try {
      await Promise.all([dispatchDue(W.tenantId), dispatchDue(W.tenantId)]);
    } finally {
      overrideEmailSender(null);
    }
    // Each of the three rows was sent once, never twice.
    for (const id of ours) expect(sent.filter((k) => k === id)).toHaveLength(1);
    expect(new Set(sent).size).toBe(sent.length);
    expect(sendingAtCall).toHaveLength(3);
    for (const n of sendingAtCall) expect(n).toBeGreaterThanOrEqual(1);
    const rows = await statuses(notes);
    expect(rows.map((r) => r.status).sort()).toEqual(["failed", "sent", "sent"]);
    const failed = rows.find((r) => r.status === "failed")!;
    expect(failed.last_error).not.toContain("exploded"); // the error name, never the message
    expect(failed.next_retry_at).not.toBeNull(); // the normal retry schedule still applies
  }, 120_000);

  it("a delivery left sending by a crash becomes failed, with no automatic retry", async () => {
    const [note] = await queueThree();
    await inTenant(W.tenantId, (em) =>
      em.execute(
        `UPDATE deliveries SET status = 'sending', updated_at = now() - interval '20 minutes'
          WHERE notification_id = ?::uuid AND channel = 'email'`,
        [fromPublicId("notification", note!)],
      ),
    );
    expect(await reapInterruptedDeliveries(W.tenantId)).toBe(1);
    const [row] = await statuses([note!]);
    expect(row).toMatchObject({ status: "failed", next_retry_at: null });
    expect(row!.last_error).toMatch(/^interrupted/);
  }, 120_000);

  it("the reaper's stuck time is the platform setting, 15 minutes by default", async () => {
    expect(await sendingStuckMinutes()).toBe(15);
  });

  it("a sending row under 15 minutes old is left alone by the reaper", async () => {
    const [note] = await queueThree();
    await inTenant(W.tenantId, (em) =>
      em.execute(
        `UPDATE deliveries SET status = 'sending', updated_at = now() - interval '5 minutes'
          WHERE notification_id = ?::uuid AND channel = 'email'`,
        [fromPublicId("notification", note!)],
      ),
    );
    expect(await reapInterruptedDeliveries(W.tenantId)).toBe(0);
    const [row] = await statuses([note!]);
    expect(row).toMatchObject({ status: "sending", last_error: null });
  }, 120_000);

  // ACA-2185: a reaped safeguarding delivery.
  const makeSafeguarding = async (note: string) =>
    inTenant(W.tenantId, (em) =>
      em.execute(`UPDATE notifications SET category = 'safeguarding' WHERE id = ?::uuid`, [
        fromPublicId("notification", note),
      ]),
    );
  const crashAfterClaim = async (note: string, providerCalled: boolean) =>
    inTenant(W.tenantId, (em) =>
      em.execute(
        `UPDATE deliveries SET status = 'sending', updated_at = now() - interval '20 minutes',
                provider_call_at = ${providerCalled ? "now() - interval '20 minutes'" : "NULL"}
          WHERE notification_id = ?::uuid AND channel = 'email'`,
        [fromPublicId("notification", note)],
      ),
    );

  it("a safeguarding delivery the provider was never called for goes back to queued and is sent once", async () => {
    const [note] = await queueThree();
    await makeSafeguarding(note!);
    await crashAfterClaim(note!, false);
    expect(await reapInterruptedDeliveries(W.tenantId)).toBe(1);
    const [requeued] = await statuses([note!]);
    expect(requeued).toMatchObject({ status: "queued", next_retry_at: null });
    // queueThree queues three notifications and dispatchDue sends every queued one: count the
    // provider calls for the ONE requeued delivery (the sender's idempotency key is the delivery id).
    const keys: string[] = [];
    overrideEmailSender(async (input) => {
      keys.push(input.idempotencyKey);
      return { status: "sent", providerRef: "sg_1" };
    });
    try {
      await dispatchDue(W.tenantId);
      await dispatchDue(W.tenantId);
    } finally {
      overrideEmailSender(null);
    }
    expect(keys.filter((k) => fromPublicId("delivery", k) === requeued!.id)).toHaveLength(1);
    expect((await statuses([note!]))[0]).toMatchObject({ status: "sent" });
  }, 120_000);

  it("a safeguarding delivery the provider may have seen is failed for a person, not sent again", async () => {
    const [note] = await queueThree();
    await makeSafeguarding(note!);
    await crashAfterClaim(note!, true);
    expect(await reapInterruptedDeliveries(W.tenantId)).toBe(1);
    const [row] = await statuses([note!]);
    expect(row).toMatchObject({ status: "failed", next_retry_at: null });
    expect(row!.last_error).toMatch(/^interrupted/);
  }, 120_000);

  // ACA-2242: the mark is the one pre-send marker for every provider call, not only safeguarding.
  it("every send marks the provider call, committed, before the provider is called", async () => {
    const [guard, other] = await queueThree();
    await makeSafeguarding(guard!);
    const marked: Record<string, boolean> = {};
    overrideEmailSender(async (i) => {
      // Read from another connection: the mark is visible only if it was committed already.
      const rows = await inTenant(W.tenantId, (em) =>
        em.execute<{ n: string; marked: boolean }[]>(
          `SELECT n.id::text AS n, d.provider_call_at IS NOT NULL AS marked
             FROM deliveries d JOIN notifications n ON n.id = d.notification_id
            WHERE d.channel = 'email' AND d.status = 'sending'`,
        ),
      );
      for (const r of rows) marked[r.n] = r.marked;
      void i;
      return { status: "sent", providerRef: "sg_2" };
    });
    try {
      await dispatchDue(W.tenantId);
    } finally {
      overrideEmailSender(null);
    }
    expect(marked[fromPublicId("notification", guard!)]).toBe(true);
    expect(marked[fromPublicId("notification", other!)]).toBe(true);
  }, 120_000);
});
