import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { commerce, iam, identity, notifications, settings } from "~encore/clients";

import { makeWorld, type World } from "../../../../../../pay/commerce/src/__tests__/test-world";
import { authAs, grant, idem } from "#lib/testing";
import { getOrm } from "../../../database/orm";
import {
  onGuardianLinks,
  onInvoices,
  onRegistrationDecided,
  onSessions,
} from "../listeners/subscriptions.listener";

/*
 * Ported from the retired fixture adapter's notifications tests: intents → inbox + delivery log
 * under shouldDeliver (mandatory, mutes, quiet hours, digest), dedupe, locked cells, push
 * devices, email without ResendApiKey (skipped, redacted), retries, announcements, and a
 * commerce event turned into a payments notification.
 */

let W: World;

const intent = (over: Record<string, unknown> = {}) => ({
  category: "payments",
  kind: "invoice_issued",
  dedupeKey: `k-${Math.random().toString(36).slice(2)}`,
  recipientUserId: W.family.userID,
  title: "Invoice INV-1",
  body: "AED 189.00 — due soon",
  data: { invoiceId: "inv_x", amountMinor: 18_900, currency: "AED", dueOn: "2026-10-05" },
  ...over,
});

async function deliveries(userId: string) {
  return withTenant(await getOrm(), { tenantID: W.tenantId }, (em) =>
    em.execute<{ channel: string; mode: string; status: string; kind: string; id: string }[]>(
      `SELECT d.id::text AS id, d.channel, d.mode, d.status, n.kind FROM deliveries d JOIN notifications n ON n.id = d.notification_id
        WHERE d.recipient_user_id = ? ORDER BY d.created_at`,
      [fromPublicId("user", userId)],
    ),
  );
}

beforeAll(async () => {
  W = await makeWorld("ntf");
});

describe("intents → inbox + delivery log", () => {
  it("records once per dedupeKey; in-app lands in the inbox; email is skipped without ResendApiKey", async () => {
    const i = intent();
    const r1 = await notifications.emitIntents({ intents: [i] }, { authData: W.owner });
    const r2 = await notifications.emitIntents({ intents: [i] }, { authData: W.owner });
    expect(r1).toEqual({ delivered: 1, duplicates: 0 });
    expect(r2).toEqual({ delivered: 0, duplicates: 1 });
    const inbox = await notifications.notifications({}, { authData: W.family });
    expect(inbox.items.filter((n) => n.title === "Invoice INV-1")).toHaveLength(1);
    expect(inbox.counts.unread).toBeGreaterThanOrEqual(1);
    const d = await deliveries(W.family.userID);
    expect(d.find((x) => x.channel === "in_app")?.status).toBe("delivered");
    // Never "sent" without a key. Inside quiet hours the email is deferred ("queued"); outside
    // them it is attempted now, and this test world has no identity contact for the guardian,
    // so it ends "bounced" before the provider is reached. Which one depends on the clock.
    expect(["skipped", "queued", "bounced"]).toContain(
      d.find((x) => x.channel === "email")?.status,
    );
  });

  it("mark read / archive moves it between folders", async () => {
    const inbox = await notifications.notifications({ folder: "unread" }, { authData: W.family });
    const id = inbox.items[0]!.id;
    await notifications.markNotifications(
      { idempotencyKey: idem(), ids: [id], action: "archive" },
      { authData: W.family },
    );
    const archived = await notifications.notifications(
      { folder: "archived" },
      { authData: W.family },
    );
    expect(archived.items.map((n) => n.id)).toContain(id);
  });

  it("a muted category skips its channel; mandatory cells can't be turned off", async () => {
    await notifications.updateNotificationPreferences(
      {
        idempotencyKey: idem(),
        patch: {
          matrix: { payments: { email: false, push: false } },
          quietHours: { enabled: false, start: "22:00", end: "07:00" },
        },
      },
      { authData: W.family2 },
    );
    await notifications.emitIntents(
      { intents: [intent({ recipientUserId: W.family2.userID })] },
      { authData: W.owner },
    );
    const d = await deliveries(W.family2.userID);
    expect(d.map((x) => x.channel)).toEqual(["in_app"]);
    await expect(
      notifications.updateNotificationPreferences(
        { idempotencyKey: idem(), patch: { matrix: { safeguarding: { push: false } } } },
        { authData: W.family2 },
      ),
    ).rejects.toMatchObject({ code: "invalid_argument" });
  });

  it("mandatory (payment_failed) reaches email even when payments email is muted", async () => {
    await notifications.emitIntents(
      {
        intents: [
          intent({
            recipientUserId: W.family2.userID,
            kind: "payment_failed",
            data: { invoiceId: "inv_y", amountMinor: 100, currency: "AED" },
          }),
        ],
      },
      { authData: W.owner },
    );
    const d = (await deliveries(W.family2.userID)).filter((x) => x.kind === "payment_failed");
    expect(d.map((x) => x.channel).sort()).toEqual(["email", "in_app"]);
  });

  it("digest mode queues for the digest instead of sending now", async () => {
    const u = authAs({ tenantID: W.tenantId, grants: [grant("guardian", W.rootPath)] });
    await notifications.updateNotificationPreferences(
      {
        idempotencyKey: idem(),
        patch: {
          mode: { payments: "digest" },
          quietHours: { enabled: false, start: "22:00", end: "07:00" },
        },
      },
      { authData: u },
    );
    await notifications.emitIntents(
      { intents: [intent({ recipientUserId: u.userID })] },
      { authData: W.owner },
    );
    const email = (await deliveries(u.userID)).find((x) => x.channel === "email");
    expect(email).toMatchObject({ mode: "digest", status: "queued" });
  });

  it("push goes to registered devices; a failed delivery is retried by the cron", async () => {
    const u = authAs({ tenantID: W.tenantId, grants: [grant("guardian", W.rootPath)] });
    await notifications.registerPushDevice(
      { idempotencyKey: idem(), platform: "ios", token: "ExponentPushToken[abcdefghijklmnop]" },
      { authData: u },
    );
    await notifications.updateNotificationPreferences(
      {
        idempotencyKey: idem(),
        patch: { quietHours: { enabled: false, start: "22:00", end: "07:00" } },
      },
      { authData: u },
    );
    await notifications.emitIntents(
      { intents: [intent({ recipientUserId: u.userID })] },
      { authData: W.owner },
    );
    const push = (await deliveries(u.userID)).find((x) => x.channel === "push")!;
    expect(push.status).toBe("sent");
    await withTenant(await getOrm(), { tenantID: W.tenantId }, (em) =>
      em.execute(
        `UPDATE deliveries SET status = 'failed', next_retry_at = now() - interval '1 minute' WHERE id = ?`,
        [push.id],
      ),
    );
    await notifications.runDeliveries();
    expect((await deliveries(u.userID)).find((x) => x.id === push.id)?.status).toBe("sent");
  });

  it("F-1: a phone registers an Expo push token; a raw APNs / FCM token is refused", async () => {
    const u = authAs({ tenantID: W.tenantId, grants: [grant("guardian", W.rootPath)] });
    const refused = [
      ["ios", "a1b2c3d4".repeat(8)], // raw APNs device token (64 hex)
      ["android", "dQw4w9WgXcQ:APA91bHun4MxP5egoKMwt2KZFBaFUH-1RYqx"], // raw FCM token
      ["ios", "ExponentPushToken[short]"],
    ] as const;
    for (const [platform, token] of refused)
      await expect(
        notifications.registerPushDevice(
          { idempotencyKey: idem(), platform, token },
          { authData: u },
        ),
      ).rejects.toMatchObject({ code: "invalid_argument" });
    const accepted = [
      ["ios", "ExponentPushToken[f1iosdevice000001]"],
      ["android", "ExpoPushToken[f1android-device_02]"],
    ] as const;
    for (const [platform, token] of accepted) {
      const r = await notifications.registerPushDevice(
        { idempotencyKey: idem(), platform, token },
        { authData: u },
      );
      expect(r.devices).toBeGreaterThanOrEqual(1);
    }
  });

  it("unregisterPushDevice revokes only the caller's own device and is idempotent", async () => {
    const u = authAs({ tenantID: W.tenantId, grants: [grant("guardian", W.rootPath)] });
    const other = authAs({ tenantID: W.tenantId, grants: [grant("guardian", W.rootPath)] });
    const token = "ExponentPushToken[unregisterdevice01]";
    await notifications.registerPushDevice(
      { idempotencyKey: idem(), platform: "ios", token },
      { authData: u },
    );
    expect((await notifications.unregisterPushDevice({ token }, { authData: other })).devices).toBe(
      0,
    );
    expect((await notifications.unregisterPushDevice({ token }, { authData: u })).devices).toBe(0);
    expect((await notifications.unregisterPushDevice({ token }, { authData: u })).devices).toBe(0);
    expect((await notifications.notificationPreferences({ authData: u })).pushDevices).toBe(0);
  });

  it("ACA-2952 G5: the revoke takes the token in the body; the legacy path form still revokes for older apps", async () => {
    const u = authAs({ tenantID: W.tenantId, grants: [grant("guardian", W.rootPath)] });
    const token = "ExponentPushToken[unregisterlegacy01]";
    await notifications.registerPushDevice(
      { idempotencyKey: idem(), platform: "ios", token },
      { authData: u },
    );
    // The legacy DELETE /notifications/push-devices/:token answers like the body form.
    expect(
      (await notifications.unregisterPushDeviceByPath({ token }, { authData: u })).devices,
    ).toBe(0);
    expect((await notifications.notificationPreferences({ authData: u })).pushDevices).toBe(0);
    await expect(
      notifications.unregisterPushDeviceByPath({ token: "not a token" }, { authData: u }),
    ).rejects.toMatchObject({ code: "invalid_argument" });
  });
});

describe("events → intents", () => {
  it("a commerce invoice-changed event becomes a payments notification for the payer (once)", async () => {
    const p = await commerce.upsertProduct(
      {
        idempotencyKey: idem(),
        kind: "event",
        name: "Gala entry",
        description: "",
        priceMinor: 6_000,
        currency: "AED",
        returnWindowDays: null,
        variants: [],
        sessions: null,
        active: true,
      },
      { authData: W.owner },
    );
    const o = await commerce.createOrderEndpoint(
      {
        idempotencyKey: idem(),
        payerUserId: W.family.userID,
        scopeId: W.dubai.id,
        lines: [{ productId: p.id, quantity: 1 }],
        submit: true,
      },
      { authData: W.owner },
    );
    const inv = o.invoice!;
    const msg = {
      version: 1 as const,
      dedupeKey: `invoice-issued:${inv.id}`,
      tenantId: W.tenantId,
      kind: "issued" as const,
      invoiceId: inv.id,
      number: inv.number,
      payerUserId: W.family.userID,
      athleteId: null,
      scopePath: W.dubai.path,
      total: inv.total,
      amountDue: inv.amountDue,
      dueOn: inv.dueOn,
      dayOffset: 0,
      occurredAt: new Date().toISOString(),
    };
    await onInvoices(msg);
    await onInvoices(msg); // redelivery
    const found = (
      await notifications.notifications({ category: "payments" }, { authData: W.family })
    ).items.filter((x) => x.data.invoiceId === inv.id);
    expect(found).toHaveLength(1);
    expect(found[0]!.kind).toBe("invoice_issued");
    expect(found[0]!.deepLink).not.toBeNull();
  });

  it("an autopay reminder names the day the card is charged (spec 057 G8)", async () => {
    const invoiceId = newPublicId("invoice");
    await onInvoices({
      version: 1,
      dedupeKey: `invoice-reminder:${invoiceId}:reminder:-3`,
      tenantId: W.tenantId,
      kind: "reminder",
      invoiceId,
      number: "INV-AUTO1",
      payerUserId: W.family.userID,
      athleteId: null,
      scopePath: W.dubai.path,
      total: { amountMinor: 50_000, currency: "AED" },
      amountDue: { amountMinor: 50_000, currency: "AED" },
      dueOn: "2099-01-10",
      dayOffset: -3,
      autopayOn: "2099-01-11",
      occurredAt: new Date().toISOString(),
    });
    const found = (
      await notifications.notifications({ category: "payments" }, { authData: W.family })
    ).items.filter((x) => x.data.invoiceId === invoiceId);
    expect(found).toHaveLength(1);
    expect(found[0]!.kind).toBe("payment_due");
    expect(found[0]!.title).toContain("11 Jan 2099");
  });

  it("a payer who turned receipt emails off gets the receipt in the app only (spec 057 V.25)", async () => {
    await settings.putValue(
      { idempotencyKey: idem(), scope: "user", key: "payments.receipts.email", value: false },
      { authData: W.family },
    );
    const invoiceId = newPublicId("invoice");
    await onInvoices({
      version: 1,
      dedupeKey: `invoice-paid:${invoiceId}`,
      tenantId: W.tenantId,
      kind: "paid",
      invoiceId,
      number: "INV-RCPT1",
      payerUserId: W.family.userID,
      athleteId: null,
      scopePath: W.dubai.path,
      total: { amountMinor: 50_000, currency: "AED" },
      amountDue: { amountMinor: 0, currency: "AED" },
      dueOn: "2099-01-10",
      dayOffset: 0,
      occurredAt: new Date().toISOString(),
    });
    const mine = (await deliveries(W.family.userID)).filter((d) => d.kind === "payment_received");
    expect(mine.length).toBeGreaterThan(0);
    expect(mine.map((d) => d.channel)).not.toContain("email");
    await settings.putValue(
      { idempotencyKey: idem(), scope: "user", key: "payments.receipts.email", value: true },
      { authData: W.family },
    );
  });

  it("a registration decision tells the guardian once", async () => {
    const msg = {
      version: 1 as const,
      dedupeKey: "reg-decided-1",
      tenantId: W.tenantId,
      registrationId: newPublicId("event"),
      decision: "waitlisted" as const,
      teamName: "U10",
      guardianUserId: W.family.userID,
      childFirstName: "Sam",
      occurredAt: new Date().toISOString(),
    };
    await onRegistrationDecided(msg);
    await onRegistrationDecided(msg); // redelivery
    const found = (
      await notifications.notifications({ category: "announcements" }, { authData: W.family })
    ).items.filter((x) => x.kind === "registration_decided");
    expect(found).toHaveLength(1);
    expect(found[0]!.title).toBe("Sam is on the waiting list in U10");
  });

  it("a cancelled session reaches the athlete's guardians (guardian-linked read model)", async () => {
    await onGuardianLinks({
      version: 1,
      dedupeKey: "gl-1",
      tenantId: W.tenantId,
      athleteId: W.athleteId,
      userId: W.family2.userID,
      kind: "linked",
      childCount: 1,
      occurredAt: new Date().toISOString(),
    });
    await onSessions({
      version: 1,
      dedupeKey: "sess-1-cancelled",
      tenantId: W.tenantId,
      eventId: newPublicId("event"),
      teamId: newPublicId("team"),
      scopePath: W.dubai.path,
      kind: "cancelled",
      title: "U10 training",
      startsAt: "2026-10-02T15:00:00Z",
      endsAt: "2026-10-02T16:00:00Z",
      previousStartsAt: null,
      previousEndsAt: null,
      reason: "Pitch waterlogged",
      athleteIds: [W.athleteId],
      occurredAt: new Date().toISOString(),
    });
    const inbox = await notifications.notifications(
      { category: "schedule" },
      { authData: W.family2 },
    );
    expect(inbox.items[0]).toMatchObject({
      kind: "session_cancelled",
      title: "Cancelled: U10 training",
      athleteId: W.athleteId,
    });
  });
});

describe("announcements", () => {
  it("resolves the audience from grants and delivers to each recipient", async () => {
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
    const preview = await notifications.previewAudience(
      { scopeIds: [], teamIds: [], personas: ["guardian"] },
      { authData: W.owner },
    );
    expect(preview.recipients).toBeGreaterThanOrEqual(1);
    const r = await notifications.sendAnnouncement(
      {
        idempotencyKey: idem(),
        audience: { scopeIds: [], teamIds: [], personas: ["guardian"] },
        channels: ["in_app", "email"],
        title: "Pitch closed Friday",
        body: "Training moves indoors.",
        sendAt: null,
      },
      { authData: W.owner },
    );
    // ACA-2120: it answers at once; the fan-out runs in the background.
    expect(r.status).toBe("sending");
    await vi.waitFor(
      async () => {
        const inbox = await notifications.notifications(
          { category: "announcements" },
          { authData: W.family },
        );
        expect(inbox.items.some((n) => n.title === "Pitch closed Friday")).toBe(true);
      },
      { timeout: 60_000, interval: 250 },
    );
    const log = await notifications.adminDeliveryLog({}, { authData: W.owner });
    expect(log.items.length).toBeGreaterThan(0);
    expect(log.items.every((x) => typeof x.recipientName === "string")).toBe(true);
    const searched = await notifications.adminDeliveryLog(
      { q: "pitch closed" },
      { authData: W.owner },
    );
    expect(searched.items.every((x) => x.title === "Pitch closed Friday")).toBe(true);
    expect(searched.items.length).toBeGreaterThan(0);

    // The feed: the recipient sees it; the sender (announcements.send) sees every sent one.
    const feed = await notifications.announcements({ authData: W.family });
    const mine = feed.items.find((x) => x.id === r.announcementId);
    expect(mine).toMatchObject({ title: "Pitch closed Friday", pinned: false });
    expect(mine!.audience).toMatch(/^Guardians in /);
    const staffFeed = await notifications.announcements({ authData: W.owner });
    expect(staffFeed.items.map((x) => x.id)).toContain(r.announcementId);
  }, 90_000);

  it("a scheduled announcement stays out of the feed until the cron releases it", async () => {
    const r = await notifications.sendAnnouncement(
      {
        idempotencyKey: idem(),
        audience: { scopeIds: [], teamIds: [], personas: ["guardian"] },
        channels: ["in_app"],
        title: "Kit day next week",
        body: "Bring your old kit.",
        sendAt: new Date(Date.now() + 3 * 86_400_000).toISOString(),
      },
      { authData: W.owner },
    );
    expect(r.status).toBe("scheduled");
    expect(r.deliveries).toBe(0);
    const feed = await notifications.announcements({ authData: W.family });
    expect(feed.items.map((x) => x.id)).not.toContain(r.announcementId);
  });

  it("audience options list personas; settings list the template catalog", async () => {
    const opts = await notifications.adminAudienceOptions({ authData: W.owner });
    expect(opts.personas.map((p) => p.persona).sort()).toEqual([
      "athlete",
      "coach",
      "guardian",
      "staff",
    ]);
    expect(opts.scopes.every((x) => x.kind !== "team")).toBe(true);
    await expect(notifications.adminAudienceOptions({ authData: W.family })).rejects.toMatchObject({
      code: "permission_denied",
    });
    const settingsInner = await notifications.adminNotificationSettings({ authData: W.owner });
    const failed = settingsInner.templates.find((t) => t.key === "payments.payment_failed");
    expect(failed).toMatchObject({ mandatory: true });
    expect(settingsInner.templates.every((t) => typeof t.sent30d === "number")).toBe(true);
    const prefs = await notifications.notificationPreferences({ authData: W.family });
    expect(Array.isArray(prefs.children)).toBe(true);
  });

  it("a family can't send announcements", async () => {
    await expect(
      notifications.sendAnnouncement(
        {
          idempotencyKey: idem(),
          audience: { scopeIds: [], teamIds: [], personas: [] },
          channels: ["in_app"],
          title: "Hi all",
          body: "Hello there",
          sendAt: null,
        },
        { authData: W.family },
      ),
    ).rejects.toMatchObject({ code: "permission_denied" });
  });
});

// Remaining behaviours from the retired fixture adapter's notifications tests (fixture-removal audit).
describe("inbox ownership, preferences, sends and the delivery log (fixture parity)", () => {
  const codeOf = (p: Promise<unknown>) =>
    p.then(
      () => "ok",
      (e: { code?: string }) => e.code ?? `unknown: ${String(e)}`,
    );

  it("never exposes another user's notification; only offered actions are accepted", async () => {
    await notifications.emitIntents(
      { intents: [intent({ title: "Invoice INV-OWN" })] },
      { authData: W.owner },
    );
    const mine = (await notifications.notifications({}, { authData: W.family })).items.find(
      (n) => n.title === "Invoice INV-OWN",
    )!;
    const other = await notifications.markNotifications(
      { idempotencyKey: idem(), ids: [mine.id], action: "read" },
      { authData: W.family2 },
    );
    expect(other.updated).toBe(0);
    expect(
      await codeOf(
        notifications.actOnNotification(
          { idempotencyKey: idem(), id: mine.id, action: "acknowledge" },
          { authData: W.family2 },
        ),
      ),
    ).toBe("not_found");
    const still = (await notifications.notifications({}, { authData: W.family })).items.find(
      (n) => n.id === mine.id,
    )!;
    expect(still.readAt).toBeNull();
    expect(
      await codeOf(
        notifications.actOnNotification(
          { idempotencyKey: idem(), id: mine.id, action: "rsvp_going" },
          { authData: W.family },
        ),
      ),
    ).toBe("invalid_argument");
  });

  it("saves quiet hours, digest and per-child settings; refuses bad times and locked cells", async () => {
    const kid = W.athleteId;
    const v = await notifications.updateNotificationPreferences(
      {
        idempotencyKey: idem(),
        patch: {
          quietHours: { enabled: true, start: "21:30", end: "06:30" },
          mode: { progress: "digest" },
          matrix: { marketing: { email: true } },
          children: { [kid]: { paused: true } },
        },
      },
      { authData: W.family },
    );
    expect(v.preference.quietHours.start).toBe("21:30");
    expect(v.preference.mode.progress).toBe("digest");
    expect(v.preference.matrix.marketing!.email).toBe(true);
    expect(v.preference.children[kid]?.paused).toBe(true);
    expect(
      await codeOf(
        notifications.updateNotificationPreferences(
          {
            idempotencyKey: idem(),
            patch: { quietHours: { enabled: true, start: "25:00", end: "07:00" } },
          },
          { authData: W.family },
        ),
      ),
    ).toBe("invalid_argument");
    expect(
      await codeOf(
        notifications.updateNotificationPreferences(
          { idempotencyKey: idem(), patch: { matrix: { marketing: { telepathy: true } } } },
          { authData: W.family },
        ),
      ),
    ).toBe("invalid_argument");
    const prefs = await notifications.notificationPreferences({ authData: W.family });
    expect(prefs.categories.find((c) => c.category === "account")?.locked).toEqual(
      expect.arrayContaining(["in_app", "push", "email"]),
    );
  });

  it("validates announcements and gates the delivery log to staff", async () => {
    const base = {
      audience: { scopeIds: [], teamIds: [], personas: ["guardian"] },
      channels: ["in_app"],
      title: "Hello all",
      body: "There is news",
      sendAt: null,
    };
    expect(
      await codeOf(
        notifications.sendAnnouncement(
          { ...base, idempotencyKey: idem(), title: " " },
          { authData: W.owner },
        ),
      ),
    ).toBe("invalid_argument");
    expect(
      await codeOf(
        notifications.sendAnnouncement(
          { ...base, idempotencyKey: idem(), channels: ["fax"] },
          { authData: W.owner },
        ),
      ),
    ).toBe("invalid_argument");
    for (const bad of [{ channels: [] }, { audience: { ...base.audience, personas: ["martian"] } }])
      expect(
        await codeOf(
          notifications.sendAnnouncement(
            { ...base, idempotencyKey: idem(), ...bad },
            { authData: W.owner },
          ),
        ),
      ).toBe("invalid_argument");
    expect(await codeOf(notifications.adminDeliveryLog({}, { authData: W.family }))).toBe(
      "permission_denied",
    );
  });

  it("only a failed delivery can be retried", async () => {
    await notifications.emitIntents(
      { intents: [intent({ title: "Invoice INV-RETRY" })] },
      { authData: W.owner },
    );
    const log = await notifications.adminDeliveryLog({ q: "INV-RETRY" }, { authData: W.owner });
    const inApp = log.items.find((x) => x.channel === "in_app")!;
    expect(inApp.status).toBe("delivered");
    expect(inApp.canRetry).toBe(false);
    expect(
      await codeOf(
        notifications.retryDelivery(
          { idempotencyKey: idem(), id: inApp.id },
          { authData: W.owner },
        ),
      ),
    ).toBe("failed_precondition");
    await withTenant(await getOrm(), { tenantID: W.tenantId }, (em) =>
      em.execute(`UPDATE deliveries SET status = 'failed' WHERE id = ?`, [
        fromPublicId("delivery", inApp.id),
      ]),
    );
    const failed = (
      await notifications.adminDeliveryLog({ status: "failed" }, { authData: W.owner })
    ).items.find((x) => x.id === inApp.id)!;
    expect(failed.canRetry).toBe(true);
    const retried = await notifications.retryDelivery(
      { idempotencyKey: idem(), id: inApp.id },
      { authData: W.owner },
    );
    expect(retried.status).not.toBe("failed");
  });

  it("academy defaults can open optional cells but never unlock mandatory ones", async () => {
    const s = await notifications.adminNotificationSettings({ authData: W.owner });
    expect(s.canEdit).toBe(true);
    const next = await notifications.updateNotificationDefaults(
      { idempotencyKey: idem(), matrix: { marketing: { push: true } } },
      { authData: W.owner },
    );
    expect(next.defaults.marketing!.push).toBe(true);
    expect(
      await codeOf(
        notifications.updateNotificationDefaults(
          { idempotencyKey: idem(), matrix: { account: { email: false } } },
          { authData: W.owner },
        ),
      ),
    ).toBe("invalid_argument");
    expect(
      await codeOf(
        notifications.updateNotificationDefaults(
          { idempotencyKey: idem(), matrix: { marketing: { push: false } } },
          { authData: W.family },
        ),
      ),
    ).toBe("permission_denied");
  });

  it("13.8: fallback order is saved, validated and shown with the WhatsApp template status", async () => {
    const s = await notifications.adminNotificationSettings({ authData: W.owner });
    expect(s.fallback).toEqual(["sms", "email"]);
    expect(s.whatsappTemplate.languages.length).toBeGreaterThan(0);
    const next = await notifications.updateNotificationDefaults(
      { idempotencyKey: idem(), fallback: ["email"] },
      { authData: W.owner },
    );
    expect(next.fallback).toEqual(["email"]);
    for (const bad of [["email", "email"], ["whatsapp"]])
      expect(
        await codeOf(
          notifications.updateNotificationDefaults(
            { idempotencyKey: idem(), fallback: bad as never },
            { authData: W.owner },
          ),
        ),
      ).toBe("invalid_argument");
  });

  it("13.8: a test send reaches only the caller and needs settings.edit", async () => {
    const r = await notifications.testNotificationChannel(
      { idempotencyKey: idem(), channel: "in_app" },
      { authData: W.owner },
    );
    expect(r).toMatchObject({ channel: "in_app", status: "sent" });
    expect(
      await codeOf(
        notifications.testNotificationChannel(
          { idempotencyKey: idem(), channel: "fax" },
          { authData: W.owner },
        ),
      ),
    ).toBe("invalid_argument");
    expect(
      await codeOf(
        notifications.testNotificationChannel(
          { idempotencyKey: idem(), channel: "in_app" },
          { authData: W.family },
        ),
      ),
    ).toBe("permission_denied");
  });
});
