import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { iam, identity, notifications } from "~encore/clients";

import { makeWorld, type World } from "../../money/commerce/test-world";
import { idem, testSlug } from "../../lib/testing";
import { getOrm as iamOrm } from "../iam/orm";
import { fanOutBatch, releaseDueAnnouncements } from "./announcement-fanout";
import { overrideEmailSender, type EmailInput } from "./channels";
import { AnnouncementRow } from "./entities";
import { getOrm } from "./orm";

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
          status: "sending",
          recipients: users.length,
          recipientIds: users.map((u) => fromPublicId("user", u)),
          audienceLabel: "Guardians",
          createdBy: W.owner.userID as never,
          createdAt: new Date(),
        });
        await em.flush();
      });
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
      expect(again).toEqual({ sent: 0, already: users.length, failed: 0 });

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
