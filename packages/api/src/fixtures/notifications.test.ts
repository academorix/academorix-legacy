import { describe, expect, it } from "vitest";

import { isApiError } from "../errors";
import { createFixtureClient } from "./client";

const NOW = new Date("2026-09-23T13:00:00Z");
const signedIn = async (email: string) => {
  const c = createFixtureClient({ latencyMs: 0, now: NOW });
  await c.signIn({ email });
  return c;
};
const code = async (p: Promise<unknown>) =>
  p.then(
    () => "ok",
    (e: unknown) => (isApiError(e) ? e.code : "unknown"),
  );
let k = 0;
const key = () => `test-${++k}`;

describe("inbox", () => {
  it("seeds a guardian's inbox with deep links, safe actions and counts", async () => {
    const c = await signedIn("sara@elite.academy");
    const page = await c.notifications();
    expect(page.items.length).toBeGreaterThan(3);
    expect(page.counts.unread).toBeGreaterThan(0);
    expect(page.items.every((n) => n.recipientUserId === "usr_sara")).toBe(true);
    const failed = page.items.find((n) => n.kind === "payment_failed");
    expect(failed?.mandatory).toBe(true);
    expect(failed?.actions.map((a) => a.kind)).toEqual(["pay"]);
    expect(failed?.deepLink?.mobile).toMatch(/^\/invoices\//);
    expect((await c.notificationCounts()).unread).toBe(page.counts.unread);
  });

  it("filters, marks read and archives", async () => {
    const c = await signedIn("sara@elite.academy");
    const safe = await c.notifications({ category: "safeguarding" });
    expect(safe.items.every((n) => n.category === "safeguarding")).toBe(true);
    const before = (await c.notificationCounts()).unread;
    const target = (await c.notifications({ folder: "unread" })).items[0]!;
    expect(
      (await c.markNotifications({ idempotencyKey: key(), ids: [target.id], action: "archive" }))
        .updated,
    ).toBe(1);
    const after = await c.notificationCounts();
    expect(after.unread).toBe(before - 1);
    expect((await c.notifications({ folder: "archived" })).items.map((n) => n.id)).toContain(
      target.id,
    );
    await c.markNotifications({ idempotencyKey: key(), ids: "all", action: "read" });
    expect((await c.notificationCounts()).unread).toBe(0);
  });

  it("never exposes another user's notification", async () => {
    const sara = await signedIn("sara@elite.academy");
    const id = (await sara.notifications()).items[0]!.id;
    const khalid = await signedIn("khalid@elite.academy");
    expect(
      await code(khalid.markNotifications({ idempotencyKey: key(), ids: [id], action: "read" })),
    ).toBe("not_found");
  });

  it("refuses 'pay' inline (the client navigates) and unknown actions", async () => {
    const c = await signedIn("sara@elite.academy");
    const pay = (await c.notifications({ category: "payments" })).items.find((n) =>
      n.actions.some((a) => a.kind === "pay"),
    )!;
    expect(
      await code(
        c.actOnNotification({ idempotencyKey: key(), notificationId: pay.id, action: "pay" }),
      ),
    ).toBe("failed_precondition");
    expect(
      await code(
        c.actOnNotification({
          idempotencyKey: key(),
          notificationId: pay.id,
          action: "rsvp_going",
        }),
      ),
    ).toBe("failed_precondition");
  });

  it("answers an RSVP inline through the schedule rules", async () => {
    const c = await signedIn("sara@elite.academy");
    const rsvp = (await c.notifications({ category: "rsvp" })).items[0];
    if (!rsvp) return; // no upcoming invitation in this world slice
    const result = await code(
      c.actOnNotification({ idempotencyKey: key(), notificationId: rsvp.id, action: "rsvp_going" }),
    );
    if (result === "ok") {
      const again = (await c.notifications({ category: "rsvp" })).items.find(
        (n) => n.id === rsvp.id,
      )!;
      expect(again.actedWith).toBe("rsvp_going");
      expect(again.readAt).not.toBeNull();
    } else {
      expect(result).toBe("failed_precondition"); // e.g. already confirmed → transition refused
    }
  });
});

describe("preferences", () => {
  it("returns the matrix with locked mandatory cells and the guardian's children", async () => {
    const c = await signedIn("sara@elite.academy");
    const v = await c.notificationPreferences();
    expect(v.categories.find((x) => x.category === "safeguarding")?.locked).toEqual([
      "in_app",
      "push",
      "email",
    ]);
    expect(v.children.length).toBeGreaterThanOrEqual(2);
    expect(v.channels.find((x) => x.channel === "sms")?.available).toBe(false);
  });

  it("refuses to mute a mandatory cell, for the guardian or per child", async () => {
    const c = await signedIn("sara@elite.academy");
    expect(
      await code(
        c.updateNotificationPreferences({
          idempotencyKey: key(),
          patch: { matrix: { safeguarding: { push: false } } },
        }),
      ),
    ).toBe("invalid_argument");
    const kid = (await c.notificationPreferences()).children[0]!.athleteId;
    expect(
      await code(
        c.updateNotificationPreferences({
          idempotencyKey: key(),
          patch: { children: { [kid]: { matrix: { account: { email: false } } } } },
        }),
      ),
    ).toBe("invalid_argument");
    expect(
      await code(
        c.updateNotificationPreferences({
          idempotencyKey: key(),
          patch: { mode: { safeguarding: "digest" } },
        }),
      ),
    ).toBe("invalid_argument");
  });

  it("saves quiet hours, digest and per-child settings; refuses other children", async () => {
    const c = await signedIn("sara@elite.academy");
    const kid = (await c.notificationPreferences()).children[0]!.athleteId;
    const v = await c.updateNotificationPreferences({
      idempotencyKey: key(),
      patch: {
        quietHours: { enabled: true, start: "21:30", end: "06:30" },
        mode: { progress: "digest" },
        matrix: { marketing: { email: true } },
        children: { [kid]: { paused: true } },
      },
    });
    expect(v.preference.quietHours.start).toBe("21:30");
    expect(v.preference.mode.progress).toBe("digest");
    expect(v.preference.matrix.marketing.email).toBe(true);
    expect(v.preference.children[kid]?.paused).toBe(true);
    expect(
      await code(
        c.updateNotificationPreferences({
          idempotencyKey: key(),
          patch: { quietHours: { enabled: true, start: "25:00", end: "07:00" } },
        }),
      ),
    ).toBe("invalid_argument");
    expect(
      await code(
        c.updateNotificationPreferences({
          idempotencyKey: key(),
          patch: { children: { ath_nobody: { paused: true } } },
        }),
      ),
    ).toBe("permission_denied");
    expect(
      await code(
        c.updateNotificationPreferences({
          idempotencyKey: key(),
          patch: { matrix: { messages: { sms: true } } },
        }),
      ),
    ).toBe("failed_precondition");
  });
});

describe("console", () => {
  it("previews an audience and sends an announcement to it", async () => {
    const c = await signedIn("reem@elite.academy");
    const opts = await c.adminAudienceOptions();
    const team = opts.teams[0]!;
    const audience = { scopeIds: [], teamIds: [team.id], personas: ["guardian" as const] };
    const preview = await c.previewAudience(audience);
    expect(preview.recipients).toBeGreaterThan(0);
    expect(preview.byPersona.coach).toBe(0);
    const res = await c.sendAnnouncement({
      idempotencyKey: "ann-1",
      audience,
      channels: ["push", "email"],
      title: "Kit day",
      body: "New kits are ready for collection.",
      sendAt: null,
    });
    expect(res).toMatchObject({ status: "sent", recipients: preview.recipients });
    expect(res.deliveries).toBeGreaterThanOrEqual(preview.recipients);
    // Idempotent replay.
    const again = await c.sendAnnouncement({
      idempotencyKey: "ann-1",
      audience,
      channels: ["push"],
      title: "x",
      body: "y",
      sendAt: null,
    });
    expect(again.announcementId).toBe(res.announcementId);
    const log = await c.adminDeliveryLog({ q: "Kit day" });
    expect(log.items.length).toBe(res.deliveries);
  });

  it("validates sends and gates roles", async () => {
    const reem = await signedIn("reem@elite.academy");
    const base = {
      audience: { scopeIds: [], teamIds: [], personas: [] },
      channels: ["email" as const],
      title: "Hi",
      body: "There",
      sendAt: null,
    };
    expect(
      await code(reem.sendAnnouncement({ ...base, idempotencyKey: key(), channels: ["sms"] })),
    ).toBe("failed_precondition");
    expect(await code(reem.sendAnnouncement({ ...base, idempotencyKey: key(), title: " " }))).toBe(
      "invalid_argument",
    );
    expect(
      await code(
        reem.sendAnnouncement({ ...base, idempotencyKey: key(), sendAt: "2020-01-01T00:00:00Z" }),
      ),
    ).toBe("invalid_argument");
    const scheduled = await reem.sendAnnouncement({
      ...base,
      idempotencyKey: key(),
      sendAt: "2026-09-30T08:00:00Z",
    });
    expect(scheduled).toMatchObject({ status: "scheduled", deliveries: 0 });
    const hessa = await signedIn("hessa@elite.academy");
    expect(await code(hessa.sendAnnouncement({ ...base, idempotencyKey: key() }))).toBe(
      "permission_denied",
    );
    expect((await hessa.adminDeliveryLog()).items.length).toBeGreaterThan(0);
    const sara = await signedIn("sara@elite.academy");
    expect(await code(sara.adminDeliveryLog())).toBe("permission_denied");
  });

  it("delivery log has every state and only retries failed ones", async () => {
    const c = await signedIn("reem@elite.academy");
    const log = await c.adminDeliveryLog({ limit: 100 });
    expect(log.totals.delivered).toBeGreaterThan(0);
    expect(log.totals.failed).toBeGreaterThan(0);
    expect(log.totals.bounced).toBeGreaterThan(0);
    const failed = (await c.adminDeliveryLog({ status: "failed" })).items[0]!;
    expect(failed.canRetry).toBe(true);
    const retried = await c.retryDelivery({ idempotencyKey: key(), deliveryId: failed.id });
    expect(retried.status).toBe("queued");
    const bounced = (await c.adminDeliveryLog({ status: "bounced" })).items[0]!;
    expect(await code(c.retryDelivery({ idempotencyKey: key(), deliveryId: bounced.id }))).toBe(
      "failed_precondition",
    );
  });

  it("settings expose templates and defaults; defaults can't unlock mandatory cells", async () => {
    const c = await signedIn("reem@elite.academy");
    const s = await c.adminNotificationSettings();
    expect(s.canEdit).toBe(true);
    expect(s.templates.find((t) => t.key === "payments.payment_failed")?.mandatory).toBe(true);
    const next = await c.updateNotificationDefaults({
      idempotencyKey: key(),
      matrix: { marketing: { push: true } },
    });
    expect(next.defaults.marketing.push).toBe(true);
    expect(
      await code(
        c.updateNotificationDefaults({
          idempotencyKey: key(),
          matrix: { account: { email: false } },
        }),
      ),
    ).toBe("invalid_argument");
  });
});
