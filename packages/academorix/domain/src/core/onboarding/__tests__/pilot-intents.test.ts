import { describe, expect, it } from "vitest";

import {
  defaultMatrix,
  defaultPreference,
  inlineActionsFor,
  isMandatory,
  notificationIntent,
  shouldDeliver,
  staffIntents,
  toNotification,
  type NotificationChannel,
} from "#core/comms/notifications";
import { coachSessionIntents, membershipSuspendedIntent } from "../pilot-intents";

/* Notification gaps audit (2026-11-11): the pure rules behind items 6, 7, 8 and 9. */

const AFTERNOON = new Date("2026-09-28T12:00:00Z"); // 16:00 in Dubai: outside quiet hours
const decision = (plan: ReturnType<typeof shouldDeliver>, ch: NotificationChannel) =>
  plan.decisions.find((d) => d.channel === ch)!;

describe("coachSessionIntents (item 6)", () => {
  const moved = () =>
    coachSessionIntents({
      kind: "moved",
      dedupeKey: "moved:evt_1:2",
      eventId: "evt_1",
      title: "U10 Training",
      startsAt: "2026-10-20T17:00:00Z",
      previousStartsAt: "2026-10-20T16:00:00Z",
      venue: "Pitch 2",
      coachUserIds: ["usr_c1", "usr_c2", "usr_c1"],
      at: "2026-10-18T08:00:00Z",
    });

  it("makes one in-app + push intent per distinct coach, deduped per change and coach", () => {
    const intents = moved();
    expect(intents.map((i) => i.recipientUserId)).toEqual(["usr_c1", "usr_c2"]);
    expect(new Set(intents.map((i) => i.dedupeKey)).size).toBe(2);
    for (const i of intents) {
      expect(i).toMatchObject({ category: "schedule", kind: "session_changed" });
      expect(i.channels).toEqual(["in_app", "push"]);
    }
  });

  it("delivers in-app and push but never email, and has no RSVP buttons", () => {
    const [i] = moved();
    const plan = shouldDeliver(i!, defaultPreference("usr_c1"), AFTERNOON, { pushPermitted: true });
    expect(decision(plan, "in_app").action).toBe("send");
    expect(decision(plan, "push").action).toBe("send");
    expect(decision(plan, "email")).toMatchObject({ action: "skip", reason: "not_requested" });
    expect(toNotification(i!, "ntf_1").actions).toEqual([]);
    // The family's copy of the same kind keeps its RSVP buttons.
    expect(
      inlineActionsFor({ category: "schedule", kind: "session_changed", data: {} }).length,
    ).toBe(2);
  });

  it("a cancelled session carries the reason, capped at the 90-character preview", () => {
    const [i] = coachSessionIntents({
      kind: "cancelled",
      dedupeKey: "cancelled:evt_1:3",
      eventId: "evt_1",
      title: "U10 Training",
      startsAt: "2026-10-20T17:00:00Z",
      reason: "x".repeat(200),
      coachUserIds: ["usr_c1"],
      at: "2026-10-18T08:00:00Z",
    });
    expect(i).toMatchObject({ kind: "session_cancelled" });
    expect(i!.body.length).toBeLessThanOrEqual(90);
  });

  it("no coaches, no intents", () => {
    expect(
      coachSessionIntents({
        kind: "moved",
        dedupeKey: "k",
        eventId: "evt_1",
        title: "t",
        startsAt: "2026-10-20T17:00:00Z",
        coachUserIds: [],
        at: "2026-10-18T08:00:00Z",
      }),
    ).toEqual([]);
  });
});

describe("messages email fallback (item 7)", () => {
  const message = (recipientUserId = "usr_g1") =>
    notificationIntent("messages", "message", {
      dedupeKey: `message:msg_1:${recipientUserId}`,
      recipientUserId,
      title: "Coach Omar · U10 schedule",
      body: "See you Saturday",
      createdAt: "2026-09-28T12:00:00Z",
      data: { threadId: "thr_1", fromName: "Coach Omar" },
    });

  it("the default matrix emails messages and staff tasks", () => {
    expect(defaultMatrix().messages.email).toBe(true);
    expect(defaultMatrix().staff.email).toBe(true);
  });

  it("a guardian with no push device gets the email", () => {
    const plan = shouldDeliver(message(), defaultPreference("usr_g1"), AFTERNOON, {
      pushPermitted: false,
    });
    expect(decision(plan, "email")).toMatchObject({ action: "send" });
    expect(decision(plan, "push").action).toBe("skip");
  });

  it("a member with a push device gets the push, not the email", () => {
    const plan = shouldDeliver(message(), defaultPreference("usr_g1"), AFTERNOON, {
      pushPermitted: true,
    });
    expect(decision(plan, "push").action).toBe("send");
    expect(decision(plan, "email")).toMatchObject({ action: "skip", reason: "push_available" });
  });

  it("one email per thread per hour: a recent one holds the next back", () => {
    const plan = shouldDeliver(message(), defaultPreference("usr_g1"), AFTERNOON, {
      pushPermitted: false,
      messageEmailRecent: true,
    });
    expect(decision(plan, "email")).toMatchObject({ action: "skip", reason: "rate_limited" });
    expect(decision(plan, "in_app").action).toBe("send");
  });

  it("the member's own preference still wins", () => {
    const prefs = defaultPreference("usr_g1");
    prefs.matrix.messages.email = false;
    const plan = shouldDeliver(message(), prefs, AFTERNOON, { pushPermitted: false });
    expect(decision(plan, "email")).toMatchObject({ action: "skip", reason: "muted" });
  });

  it("other categories keep emailing alongside a push device", () => {
    const plan = shouldDeliver(
      notificationIntent("payments", "payment_due", {
        dedupeKey: "d1",
        recipientUserId: "usr_g1",
        title: "Due",
        body: "Due",
        createdAt: "2026-09-28T12:00:00Z",
        data: { invoiceId: "inv_1", amountMinor: 100, currency: "AED", dueOn: "2026-10-01" },
      }),
      defaultPreference("usr_g1"),
      AFTERNOON,
      { pushPermitted: true },
    );
    expect(decision(plan, "email").action).toBe("send");
  });
});

describe("incident reported to staff (item 8)", () => {
  const intents = staffIntents({
    kind: "incident_reported_staff",
    recordId: "inc_1",
    data: { incidentId: "inc_1" },
    recipientUserIds: ["usr_dsl", "usr_head"],
    at: "2026-10-17T08:00:00Z",
  });

  it("is mandatory and urgent: push and email go out even when switched off, in quiet hours", () => {
    const prefs = defaultPreference("usr_dsl");
    prefs.matrix.staff = { in_app: false, push: false, email: false, sms: false, whatsapp: false };
    const night = new Date("2026-09-28T20:00:00Z"); // midnight in Dubai
    const plan = shouldDeliver(intents[0]!, prefs, night, { pushPermitted: true });
    expect(isMandatory(intents[0]!)).toBe(true);
    for (const ch of ["in_app", "push", "email"] as const)
      expect(decision(plan, ch)).toMatchObject({ action: "send", reason: "mandatory" });
  });

  it("carries no child, no athlete and no detail", () => {
    for (const i of intents) {
      expect(i.athleteId ?? null).toBeNull();
      expect(JSON.stringify(i)).not.toMatch(/ath_|athlete|child|first name/i);
      expect(Object.keys(i.data)).toEqual(["incidentId"]);
    }
  });
});

describe("membershipSuspendedIntent (item 9)", () => {
  const intent = (bookingsCancelled: number) =>
    membershipSuspendedIntent({
      dedupeKey: "membership-suspended:mem_1:inv_1",
      payerUserId: "usr_p1",
      athleteId: "ath_1",
      membershipId: "mem_1",
      invoiceId: "inv_1",
      bookingsCancelled,
      at: "2026-10-17T05:00:00Z",
    });

  it("one invoice over several memberships reads as one notice with the count", () => {
    const i = membershipSuspendedIntent({
      dedupeKey: "membership-suspended:invoice:inv_1",
      payerUserId: "usr_p1",
      membershipId: "mem_1",
      invoiceId: "inv_1",
      bookingsCancelled: 3,
      membershipCount: 2,
      at: "2026-10-17T05:00:00Z",
    });
    expect(i.body).toBe(
      "2 memberships are on hold; 3 booked sessions were cancelled. Pay the overdue invoice to restore them.",
    );
    expect(i.data).toMatchObject({ membershipCount: 2, bookingsCancelled: 3 });
  });

  it("is mandatory: in-app, push and email even when every channel is switched off", () => {
    const prefs = defaultPreference("usr_p1");
    prefs.matrix.payments = {
      in_app: false,
      push: false,
      email: false,
      sms: false,
      whatsapp: false,
    };
    const plan = shouldDeliver(intent(2), prefs, AFTERNOON, { pushPermitted: true });
    expect(isMandatory(intent(2))).toBe(true);
    for (const ch of ["in_app", "push", "email"] as const)
      expect(decision(plan, ch)).toMatchObject({ action: "send", reason: "mandatory" });
  });

  it("says how many sessions were cancelled, in a preview of 90 characters or fewer", () => {
    for (const n of [0, 1, 2, 999]) {
      const i = intent(n);
      expect(i.body.length).toBeLessThanOrEqual(90);
      expect(i.title.length).toBeLessThanOrEqual(90);
    }
    expect(intent(1).body).toContain("1 booked session was cancelled");
    expect(intent(3).body).toContain("3 booked sessions were cancelled");
    expect(intent(0).body).not.toMatch(/cancelled/);
  });

  it("opens the unpaid invoice", () => {
    expect(toNotification(intent(1), "ntf_1").deepLink?.mobile).toBe("/invoices/inv_1");
  });
});
