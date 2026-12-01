import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { accounts as identity, iam, notifications } from "~encore/clients";

import { makeWorld, type World } from "../../../../academorix/money/commerce/src/__tests__/test-world";
import { authAs, grant, idem } from "#lib/testing";
import { getOrm } from "../database/orm";
import { AnnouncementRow } from "../database/entities/entities";

/*
 * Announcement translations: validates locales, rejects incomplete translations,
 * stores translations correctly, and enforces tenant isolation. Note: tests that
 * require setting language preferences (Arabic/Russian) are deferred until brief 07
 * merges, which adds `recipientLocale` and the `communication` column.
 */

let W: World;

beforeAll(async () => {
  W = await makeWorld("ann-trans");
});

describe("announcement translations", () => {
  it("translations are stored correctly and the default is used when no translation exists", async () => {
    await identity.addMembership({
      userId: W.family.userID,
      tenantId: W.tenantId,
      personas: ["family"],
      requireVerified: false,
    });
    await iam.createGrant(
      {
        idempotencyKey: idem(),
        subjectUserId: W.family.userID,
        role: "guardian",
        scopeId: W.rootScopeId,
      },
      { authData: W.owner },
    );

    const r = await notifications.sendAnnouncement(
      {
        idempotencyKey: idem(),
        audience: { scopeIds: [], teamIds: [], personas: ["guardian"] },
        channels: ["in_app"],
        title: "Training cancelled",
        body: "The pitch is waterlogged.",
        translations: {
          ar: { title: "تم إلغاء التدريب", body: "الملعب مغمور بالمياه." },
          ru: { title: "Тренировка отменена", body: "Пол затоплен." },
        },
        sendAt: null,
      },
      { authData: W.owner },
    );

    // ACA-2120: it answers at once; the fan-out runs in the background.
    expect(r.status).toBe("sending");

    // Verify the announcement row has the translations stored
    const row = await withTenant(await getOrm(), { tenantID: W.tenantId }, (em) =>
      em.findOne(AnnouncementRow, { id: r.announcementId as never }),
    );

    expect(row).toBeTruthy();
    expect(row!.translations).toMatchObject({
      ar: { title: "تم إلغاء التدريب", body: "الملعب مغمور بالمياه." },
      ru: { title: "Тренировка отменена", body: "Пол затоплен." },
    });

    // Recipients without a language preference get the default
    let found: Awaited<ReturnType<typeof notifications.notifications>>["items"][number] | undefined;
    await vi.waitFor(
      async () => {
        const inbox = await notifications.notifications(
          { category: "announcements" },
          { authData: W.family },
        );
        found = inbox.items.find((n) => n.title === "Training cancelled");
        expect(found).toBeTruthy();
      },
      { timeout: 60_000, interval: 250 },
    );
    expect(found!.body).toBe("The pitch is waterlogged.");
    expect(found!.data.announcementId).toBe(r.announcementId);
  }, 90_000);

  it("a half-filled translation is rejected", async () => {
    await expect(
      notifications.sendAnnouncement(
        {
          idempotencyKey: idem(),
          audience: { scopeIds: [], teamIds: [], personas: ["guardian"] },
          channels: ["in_app"],
          title: "Incomplete",
          body: "Should fail",
          translations: {
            ar: { title: "عنوان فقط", body: "" },
          },
          sendAt: null,
        },
        { authData: W.owner },
      ),
    ).rejects.toMatchObject({ code: "invalid_argument" });

    await expect(
      notifications.sendAnnouncement(
        {
          idempotencyKey: idem(),
          audience: { scopeIds: [], teamIds: [], personas: ["guardian"] },
          channels: ["in_app"],
          title: "Incomplete",
          body: "Should fail",
          translations: {
            ar: { title: "", body: "نص فقط" },
          },
          sendAt: null,
        },
        { authData: W.owner },
      ),
    ).rejects.toMatchObject({ code: "invalid_argument" });
  });

  it("the scheduled path keeps translations", async () => {
    const future = new Date(Date.now() + 3 * 86_400_000).toISOString();
    const r = await notifications.sendAnnouncement(
      {
        idempotencyKey: idem(),
        audience: { scopeIds: [], teamIds: [], personas: ["guardian"] },
        channels: ["in_app"],
        title: "Scheduled announcement",
        body: "English version",
        translations: {
          ar: { title: "إعلان مجدول", body: "النسخة العربية" },
        },
        sendAt: future,
      },
      { authData: W.owner },
    );

    expect(r.status).toBe("scheduled");
    expect(r.deliveries).toBe(0);

    // Verify the announcement row has the translations
    const row = await withTenant(await getOrm(), { tenantID: W.tenantId }, (em) =>
      em.findOne(AnnouncementRow, { id: r.announcementId as never }),
    );

    expect(row).toBeTruthy();
    expect(row!.translations).toMatchObject({
      ar: { title: "إعلان مجدول", body: "النسخة العربية" },
    });
  });

  it("tenant B cannot see tenant A's announcements or translations", async () => {
    // Create a second tenant
    const W2 = await makeWorld("ann-trans-2");

    // Send announcement in tenant A
    const r1 = await notifications.sendAnnouncement(
      {
        idempotencyKey: idem(),
        audience: { scopeIds: [], teamIds: [], personas: ["guardian"] },
        channels: ["in_app"],
        title: "Tenant A announcement",
        body: "Private to A",
        translations: {
          ar: { title: "إعلان المستأجر أ", body: "خاص بالمستأجر أ" },
        },
        sendAt: null,
      },
      { authData: W.owner },
    );

    // Try to read it from tenant B
    const feedB = await notifications.announcements({ authData: W2.owner });
    expect(feedB.items.map((x) => x.id)).not.toContain(r1.announcementId);

    // Direct query in tenant B's context returns nothing
    const row = await withTenant(await getOrm(), { tenantID: W2.tenantId }, (em) =>
      em.findOne(AnnouncementRow, { id: r1.announcementId as never }),
    );
    expect(row).toBeNull();
  });

  it("unsupported locale is rejected", async () => {
    await expect(
      notifications.sendAnnouncement(
        {
          idempotencyKey: idem(),
          audience: { scopeIds: [], teamIds: [], personas: ["guardian"] },
          channels: ["in_app"],
          title: "Bad locale",
          body: "Should fail",
          translations: {
            fr: { title: "Français", body: "En français" },
          },
          sendAt: null,
        },
        { authData: W.owner },
      ),
    ).rejects.toMatchObject({ code: "invalid_argument" });
  });
});
