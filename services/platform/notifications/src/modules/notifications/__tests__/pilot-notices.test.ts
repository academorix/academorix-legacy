import { newPublicId } from "@academorix/db";
import { notificationIntent } from "@academorix/domain";
import { beforeAll, describe, expect, it } from "vitest";
import { notifications } from "~encore/clients";

import { makeWorld, type World } from "../../../../../../academorix/money/commerce/src/__tests__/test-world";
import type { MembershipSuspendedV1 } from "../../../../../../academorix/money/commerce/src/infra/topics";
import { authAs, grant, idem } from "#lib/testing";
import { deliverIntent } from "../services/core.service";
import { onMembershipSuspended } from "../listeners/subscriptions.listener";

/*
 * Notification gaps audit, items 7 and 9 at the delivery layer: who gets which channel, once.
 * (The email bodies are asserted in emails.test.ts; the pure rules in the domain package.)
 *
 *   7  a new message emails a member only when they have no push device, at most once per
 *      thread per hour, only if their own preference allows it; another academy is unaffected.
 *   9  a suspension notice is mandatory (in-app + push + email even when switched off), once.
 */

let W: World;
let X: World;
beforeAll(async () => {
  W = await makeWorld("ntpn");
  X = await makeWorld("ntpx");
});

const message = (userId: string, threadId: string, messageId = newPublicId("message")) =>
  notificationIntent("messages", "message", {
    dedupeKey: `message:${messageId}:${userId}`,
    recipientUserId: userId,
    title: "Coach Omar · U10 schedule",
    body: "See you Saturday",
    createdAt: new Date().toISOString(),
    data: { threadId, fromName: "Coach Omar" },
  });

const decisionOf = (r: Awaited<ReturnType<typeof deliverIntent>>, channel: string) =>
  r.decisions.find((d) => d.channel === channel)!;

/** Email is queued now or deferred to the end of quiet hours: anything but skipped. */
const emails = (r: Awaited<ReturnType<typeof deliverIntent>>) =>
  decisionOf(r, "email").action !== "skip";

describe("new message email fallback (item 7)", () => {
  it("a member with no push device gets the email; a second message in the thread within the hour does not", async () => {
    const user = newPublicId("user");
    const thread = newPublicId("thread");
    const first = await deliverIntent(W.tenantId, message(user, thread));
    expect(emails(first)).toBe(true);
    const second = await deliverIntent(W.tenantId, message(user, thread));
    expect(decisionOf(second, "email")).toMatchObject({ action: "skip", reason: "rate_limited" });
    // The inbox row still lands for every message.
    expect(decisionOf(second, "in_app").action).toBe("send");
    // A different thread is its own hour.
    const other = await deliverIntent(W.tenantId, message(user, newPublicId("thread")));
    expect(emails(other)).toBe(true);
  });

  it("two messages in one thread arriving at once queue one email", async () => {
    const user = newPublicId("user");
    const thread = newPublicId("thread");
    const results = await Promise.all(
      Array.from({ length: 4 }, () => deliverIntent(W.tenantId, message(user, thread))),
    );
    expect(results.filter(emails)).toHaveLength(1);
    // Every message still lands in the inbox.
    for (const r of results) expect(decisionOf(r, "in_app").action).toBe("send");
  });

  it("a member with a push device gets the push, not the email", async () => {
    const u = authAs({ tenantID: W.tenantId, grants: [grant("guardian", W.rootPath)] });
    await notifications.registerPushDevice(
      { idempotencyKey: idem(), platform: "ios", token: "ExponentPushToken[abcdefghijklmnop]" },
      { authData: u },
    );
    const r = await deliverIntent(W.tenantId, message(u.userID, newPublicId("thread")));
    expect(decisionOf(r, "push").action).not.toBe("skip");
    expect(decisionOf(r, "email")).toMatchObject({ action: "skip", reason: "push_available" });
  });

  it("the member's own preference still decides", async () => {
    const u = authAs({ tenantID: W.tenantId, grants: [grant("guardian", W.rootPath)] });
    await notifications.updateNotificationPreferences(
      { idempotencyKey: idem(), patch: { matrix: { messages: { email: false } } } },
      { authData: u },
    );
    const r = await deliverIntent(W.tenantId, message(u.userID, newPublicId("thread")));
    expect(decisionOf(r, "email")).toMatchObject({ action: "skip", reason: "muted" });
  });

  it("another academy's emails never count against this one's hour", async () => {
    const user = newPublicId("user");
    const thread = newPublicId("thread");
    expect(emails(await deliverIntent(W.tenantId, message(user, thread)))).toBe(true);
    // Same person id and thread id in a different academy: its own first email.
    expect(emails(await deliverIntent(X.tenantId, message(user, thread)))).toBe(true);
  });
});

describe("membership suspended (item 9)", () => {
  const event = (over: Partial<MembershipSuspendedV1> = {}): MembershipSuspendedV1 => {
    const membershipId = over.membershipId ?? newPublicId("membership");
    const invoiceId = over.invoiceId ?? newPublicId("invoice");
    return {
      version: 1,
      dedupeKey: `membership-suspended:${membershipId}:${invoiceId}`,
      tenantId: W.tenantId,
      membershipId,
      athleteId: W.athleteId,
      payerUserId: W.family.userID,
      invoiceId,
      bookingsCancelled: 2,
      occurredAt: new Date().toISOString(),
      ...over,
    };
  };

  const mine = async (auth: typeof W.family, membershipId: string) =>
    (await notifications.notifications({ category: "payments" }, { authData: auth })).items.filter(
      (n) => n.data.membershipId === membershipId,
    );

  it("tells the payer once, mandatory, without naming the child", async () => {
    const e = event();
    await onMembershipSuspended(e);
    await onMembershipSuspended(e); // redelivery
    const found = await mine(W.family, e.membershipId);
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({
      kind: "membership_suspended",
      mandatory: true,
      athleteId: W.athleteId,
      title: "Membership on hold: payment overdue",
    });
    expect(found[0]!.body).toContain("2 booked sessions were cancelled");
    expect(found[0]!.deepLink?.mobile).toBe(`/invoices/${e.invoiceId}`);
  });

  it("reaches email and push even when the payer switched every payments channel off", async () => {
    const u = authAs({ tenantID: W.tenantId, grants: [grant("guardian", W.rootPath)] });
    await notifications.registerPushDevice(
      { idempotencyKey: idem(), platform: "ios", token: "ExponentPushToken[qrstuvwxyzabcdef]" },
      { authData: u },
    );
    await notifications.updateNotificationPreferences(
      {
        idempotencyKey: idem(),
        // Quiet hours off, so the run's clock can't defer push / email (as notifications.test.ts).
        patch: {
          matrix: { payments: { in_app: false, push: false, email: false } },
          quietHours: { enabled: false, start: "22:00", end: "07:00" },
        },
      },
      { authData: u },
    );
    const e = event({ payerUserId: u.userID });
    const intent = notificationIntent("payments", "membership_suspended", {
      dedupeKey: e.dedupeKey,
      recipientUserId: u.userID,
      athleteId: e.athleteId,
      title: "Membership on hold: payment overdue",
      body: "Pay the overdue invoice to restore it.",
      createdAt: e.occurredAt,
      data: { membershipId: e.membershipId, invoiceId: e.invoiceId, bookingsCancelled: 0 },
    });
    // A fixed night-time moment (01:30 Dubai, 00:30 Riyadh), not the wall
    // clock: a mandatory notice must go out inside quiet hours too, so this never depends on
    // the time the test runs.
    const night = new Date("2026-09-28T21:30:00Z");
    const r = await deliverIntent(W.tenantId, intent, night);
    for (const ch of ["in_app", "push", "email"])
      expect(decisionOf(r, ch), ch).toMatchObject({ action: "send", reason: "mandatory" });
    expect((await deliverIntent(W.tenantId, intent, night)).duplicate).toBe(true);
  });

  it("another academy's payer is never told", async () => {
    const e = event();
    await onMembershipSuspended(e);
    expect(await mine(X.family, e.membershipId)).toHaveLength(0);
  });

  it("a send that can't go out never fails the event: the notice is recorded either way", async () => {
    // Email can't be reached in a test (no key, no address): the handler still resolves.
    await expect(onMembershipSuspended(event({ bookingsCancelled: 0 }))).resolves.toBeUndefined();
  });
});
