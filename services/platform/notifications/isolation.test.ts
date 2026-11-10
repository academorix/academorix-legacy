import { withGlobal, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { beforeAll, describe, expect, it } from "vitest";
import { iam, identity, notifications } from "~encore/clients";

import { makeWorld, type World } from "../../money/commerce/test-world";
import { idem } from "../../lib/testing";
import { NotificationRow } from "./entities";
import { getOrm } from "./orm";

describe("notifications isolation", () => {
  let A: World;
  let B: World;
  let noteA: string;

  beforeAll(async () => {
    A = await makeWorld("na");
    B = await makeWorld("nb");
    await notifications.emitIntents(
      {
        intents: [
          {
            category: "announcements",
            kind: "announcement",
            dedupeKey: "iso-1",
            recipientUserId: A.family.userID,
            title: "A only",
            body: "For A",
            data: { announcementId: "ann_x" },
          },
        ],
      },
      { authData: A.owner },
    );
    noteA = (await notifications.notifications({}, { authData: A.family })).items[0]!.id;
  });

  it("list: the same user id in tenant B sees none of A's notifications", async () => {
    const sameUserInB = { ...A.family, tenantID: B.tenantId };
    expect((await notifications.notifications({}, { authData: sameUserInB })).items).toEqual([]);
  });

  it("get / update: B acting on A's notification is not_found", async () => {
    await expect(
      notifications.actOnNotification(
        { idempotencyKey: idem(), id: noteA, action: "acknowledge" },
        { authData: B.family },
      ),
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("delete (archive): B archiving A's notification changes nothing", async () => {
    const r = await notifications.markNotifications(
      { idempotencyKey: idem(), ids: [noteA], action: "archive" },
      { authData: B.family },
    );
    expect(r.updated).toBe(0);
  });

  it("delivery log: B's staff see none of A's deliveries", async () => {
    expect((await notifications.adminDeliveryLog({}, { authData: B.owner })).items).toEqual([]);
  });

  it("RLS fail-closed: a query without withTenant sees zero rows", async () => {
    const orm = await getOrm();
    const n = await withGlobal(orm, (em) =>
      em.execute<{ n: string }[]>(`SELECT COUNT(*)::text AS n FROM notifications`),
    );
    expect(n[0]!.n).toBe("0");
    expect(await withTenant(orm, A.owner, (em) => em.count(NotificationRow, {}))).toBeGreaterThan(
      0,
    );
  });

  it("email suppressions + WhatsApp contacts: B and an unscoped query see none of A's rows", async () => {
    const orm = await getOrm();
    await withTenant(orm, A.owner, async (em) => {
      await em.execute(
        `INSERT INTO email_suppressions (tenant_id, to_hash, reason, at)
         VALUES (NULLIF(current_setting('app.tenant_id', true), '')::uuid, 'iso-hash', 'hard_bounce', now())`,
      );
      await em.execute(
        `INSERT INTO whatsapp_contacts (tenant_id, to_hash, last_outbound_at)
         VALUES (NULLIF(current_setting('app.tenant_id', true), '')::uuid, 'iso-hash', now())`,
      );
    });
    const count = (em: EntityManager) =>
      em.execute<{ n: string }[]>(
        `SELECT ((SELECT COUNT(*) FROM email_suppressions) + (SELECT COUNT(*) FROM whatsapp_contacts))::text AS n`,
      );
    expect((await withTenant(orm, B.owner, count))[0]!.n).toBe("0");
    expect((await withGlobal(orm, count))[0]!.n).toBe("0");
    expect((await withTenant(orm, A.owner, count))[0]!.n).toBe("2");
  });

  it("an ORM query outside withTenant is refused", async () => {
    const orm = await getOrm();
    await expect(orm.em.fork().find(NotificationRow, {})).rejects.toThrow(/tenant/);
  });

  it("announcement_reads: B can't mark, count or see A's receipts", async () => {
    await identity.addMembership({
      userId: A.family.userID,
      tenantId: A.tenantId,
      personas: ["family"],
      requireVerified: false,
    });
    await iam.createGrant(
      {
        idempotencyKey: idem(),
        subjectUserId: A.family.userID,
        role: "guardian",
        scopeId: A.rootScopeId,
      },
      { authData: A.owner },
    );
    const sent = await notifications.sendAnnouncement(
      {
        idempotencyKey: idem(),
        audience: { scopeIds: [], teamIds: [], personas: ["guardian"] },
        channels: ["in_app"],
        title: "Reads isolation",
        body: "Only A",
        translations: {},
        sendAt: null,
      },
      { authData: A.owner },
    );
    const mark = await notifications.markAnnouncementRead(
      { announcementId: sent.announcementId },
      { authData: A.family },
    );
    expect(mark.recorded).toBe(true);

    // Tenant B (even its owner, who may send) can't see that A's announcement exists.
    for (const authData of [B.family, B.owner])
      await expect(
        notifications.markAnnouncementRead({ announcementId: sent.announcementId }, { authData }),
      ).rejects.toMatchObject({ code: "not_found" });

    const since = new Date(Date.now() - 86_400_000).toISOString();
    const a = await notifications.engagementForReports({ tenantId: A.tenantId, since });
    expect(a.announcements.reduce((n, x) => n + x.readers, 0)).toBeGreaterThan(0);
    const b = await notifications.engagementForReports({ tenantId: B.tenantId, since });
    expect(b.announcements).toEqual([]);

    const orm = await getOrm();
    const count = (em: EntityManager) =>
      em.execute<{ n: string }[]>(`SELECT COUNT(*)::text AS n FROM announcement_reads`);
    expect((await withTenant(orm, B.owner, count))[0]!.n).toBe("0");
    expect((await withGlobal(orm, count))[0]!.n).toBe("0");
    expect((await withTenant(orm, A.owner, count))[0]!.n).toBe("1");
  });
});
