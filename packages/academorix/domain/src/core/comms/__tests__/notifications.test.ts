import { describe, expect, it } from "vitest";

import { TEXT_POLICY } from "../notification-policy";

import {
  CATEGORY_INFO,
  batchDigests,
  canTransition,
  DEEP_LINKS,
  DELIVERY_STATUSES,
  deepLinkFor,
  defaultMatrix,
  defaultPreference,
  describeAudience,
  inFolder,
  inQuietHours,
  inlineActionsFor,
  isBillingExemptNotice,
  isChildSafetyNotice,
  isLockedCell,
  isMandatory,
  isUrgent,
  nextLocalTime,
  nextRetryAt,
  notificationIntent,
  recordDelivery,
  shouldDeliver,
  toNotification,
  unreadCount,
  type DeliveryRecord,
  type NotificationCategory,
  type NotificationChannel,
  type NotificationIntent,
  type Preference,
  NOTIFICATION_CATEGORIES,
  NOTIFICATION_CATEGORY_MODULES,
  notificationCategoryOffered,
  endOfDayIn,
  needsYouDeadline,
} from "../notifications";

const prefs = (over: Partial<Preference> = {}): Preference => ({
  ...defaultPreference("usr_g1", "Asia/Dubai"),
  ...over,
});

const rsvp = (over: Partial<NotificationIntent> = {}) =>
  ({
    ...notificationIntent("rsvp", "rsvp_reminder", {
      dedupeKey: "rsvp:evt_1:usr_g1",
      recipientUserId: "usr_g1",
      athleteId: "ath_1",
      title: "Answer for Saturday",
      body: "U12 training at 09:00",
      createdAt: "2026-09-28T10:00:00Z",
      data: { eventId: "evt_1", startsAt: "2026-10-03T05:00:00Z", title: "U12 training" },
    }),
    ...over,
  }) as NotificationIntent;

const pickup = notificationIntent("safeguarding", "pickup_notice", {
  dedupeKey: "pickup:1",
  recipientUserId: "usr_g1",
  athleteId: "ath_1",
  title: "Pickup",
  body: "Collected by Aunt Mona",
  createdAt: "2026-09-28T19:00:00Z",
  data: { athleteId: "ath_1", pickupBy: "Mona", at: "2026-09-28T19:00:00Z" },
});

const failedPayment = notificationIntent("payments", "payment_failed", {
  dedupeKey: "pf:inv_1",
  recipientUserId: "usr_g1",
  title: "Payment failed",
  body: "Card declined",
  createdAt: "2026-09-28T19:00:00Z",
  data: { invoiceId: "inv_1", amountMinor: 45000, currency: "AED" },
});

const decision = (plan: ReturnType<typeof shouldDeliver>, ch: NotificationChannel) =>
  plan.decisions.find((d) => d.channel === ch)!;

// 20:00 UTC = 00:00 Dubai (UTC+4). 12:00 UTC = 16:00 Dubai.
const DUBAI_MIDNIGHT = new Date("2026-09-28T20:00:00Z");
const DUBAI_AFTERNOON = new Date("2026-09-28T12:00:00Z");

describe("quiet hours", () => {
  const q = { enabled: true, start: "22:00", end: "07:00" };

  it("spans midnight in the recipient's zone", () => {
    expect(inQuietHours(q, "Asia/Dubai", DUBAI_MIDNIGHT)).toBe(true);
    expect(inQuietHours(q, "Asia/Dubai", new Date("2026-09-28T17:59:00Z"))).toBe(false); // 21:59
    expect(inQuietHours(q, "Asia/Dubai", new Date("2026-09-28T18:00:00Z"))).toBe(true); // 22:00
    expect(inQuietHours(q, "Asia/Dubai", new Date("2026-09-29T02:59:00Z"))).toBe(true); // 06:59
    expect(inQuietHours(q, "Asia/Dubai", new Date("2026-09-29T03:00:00Z"))).toBe(false); // 07:00 end is exclusive
  });

  it("is evaluated in the recipient's timezone, not UTC", () => {
    const now = new Date("2026-09-28T20:00:00Z"); // 00:00 Dubai, 21:00 London (BST)
    expect(inQuietHours(q, "Asia/Dubai", now)).toBe(true);
    expect(inQuietHours(q, "Europe/London", now)).toBe(false);
    expect(inQuietHours(q, "America/New_York", now)).toBe(false); // 16:00
  });

  it("handles same-day windows and disabled/zero-length windows", () => {
    const day = { enabled: true, start: "13:00", end: "15:00" };
    expect(inQuietHours(day, "UTC", new Date("2026-09-28T14:00:00Z"))).toBe(true);
    expect(inQuietHours(day, "UTC", new Date("2026-09-28T16:00:00Z"))).toBe(false);
    expect(inQuietHours({ ...q, enabled: false }, "Asia/Dubai", DUBAI_MIDNIGHT)).toBe(false);
    expect(
      inQuietHours({ enabled: true, start: "08:00", end: "08:00" }, "UTC", DUBAI_MIDNIGHT),
    ).toBe(false);
  });

  it("finds the next local wall-clock time across midnight and DST", () => {
    expect(nextLocalTime("07:00", "Asia/Dubai", DUBAI_MIDNIGHT).toISOString()).toBe(
      "2026-09-29T03:00:00.000Z",
    );
    // London falls back on 2026-10-25 at 02:00 BST → 01:00 GMT. 07:00 GMT the next day = 07:00Z.
    expect(
      nextLocalTime("07:00", "Europe/London", new Date("2026-10-24T23:30:00Z")).toISOString(),
    ).toBe("2026-10-25T07:00:00.000Z");
  });

  it("defers non-mandatory push/email to the end of quiet hours; in-app is silent so it lands now", () => {
    const plan = shouldDeliver(rsvp(), prefs(), DUBAI_MIDNIGHT);
    expect(decision(plan, "in_app").action).toBe("send");
    expect(decision(plan, "push")).toMatchObject({
      action: "defer",
      reason: "quiet_hours",
      sendAt: "2026-09-29T03:00:00.000Z",
    });
    expect(
      shouldDeliver(rsvp(), prefs(), DUBAI_AFTERNOON).decisions.find((d) => d.channel === "push")
        ?.action,
    ).toBe("send");
  });

  it("keeps a sandbox academy's non-staff recipient to the inbox", () => {
    const plan = shouldDeliver(rsvp(), prefs(), DUBAI_AFTERNOON, { sandboxNonStaff: true });
    expect(decision(plan, "in_app").action).toBe("send");
    for (const d of plan.decisions.filter((x) => x.channel !== "in_app"))
      expect(d).toMatchObject({ action: "skip" });
    expect(decision(plan, "push").reason).toBe("sandbox");
    expect(
      shouldDeliver(rsvp(), prefs(), DUBAI_AFTERNOON, { sandboxNonStaff: false }).decisions.find(
        (d) => d.channel === "push",
      )?.action,
    ).toBe("send");
  });
});

describe("mandatory categories", () => {
  it("identifies safeguarding, account and failed payment only", () => {
    expect(isMandatory(pickup)).toBe(true);
    expect(isMandatory({ category: "account", kind: "new_sign_in" })).toBe(true);
    expect(isMandatory(failedPayment)).toBe(true);
    expect(isMandatory({ category: "payments", kind: "payment_due" })).toBe(false);
    expect(isMandatory(rsvp())).toBe(false);
    expect(isLockedCell("safeguarding", "push")).toBe(true);
    expect(isLockedCell("safeguarding", "sms")).toBe(false);
    expect(isLockedCell("payments", "email")).toBe(false);
  });

  it("can't be muted — even when the matrix and the child say off", () => {
    const p = prefs();
    p.matrix.safeguarding = {
      in_app: false,
      push: false,
      email: false,
      sms: false,
      whatsapp: false,
    };
    p.children.ath_1 = { paused: true };
    const plan = shouldDeliver(pickup, p, DUBAI_AFTERNOON);
    expect(plan.mandatory).toBe(true);
    for (const ch of ["in_app", "push", "email"] as const)
      expect(decision(plan, ch)).toMatchObject({ action: "send", reason: "mandatory" });
    expect(decision(plan, "sms").reason).toBe("channel_unavailable");
  });

  it("urgent safeguarding pierces quiet hours and digest", () => {
    const p = prefs({ mode: { ...prefs().mode, safeguarding: "digest" } });
    const plan = shouldDeliver(pickup, p, DUBAI_MIDNIGHT);
    expect(decision(plan, "push").action).toBe("send");
  });

  it("failed payment can't be muted, digested or held back by quiet hours", () => {
    const p = prefs({ mode: { ...prefs().mode, payments: "digest" } });
    p.matrix.payments = { in_app: false, push: false, email: false, sms: false, whatsapp: false };
    for (const at of [DUBAI_MIDNIGHT, DUBAI_AFTERNOON]) {
      const plan = shouldDeliver(failedPayment, p, at);
      for (const ch of ["in_app", "push", "email"] as const)
        expect(decision(plan, ch)).toMatchObject({ action: "send", reason: "mandatory" });
    }
  });

  it("a mandatory kind is sent inside quiet hours, a muted or not (spec 057)", () => {
    const suspended = notificationIntent("payments", "membership_suspended", {
      dedupeKey: "ms:mem_1",
      recipientUserId: "usr_g1",
      title: "Membership on hold",
      body: "Pay the overdue invoice to restore it.",
      createdAt: "2026-09-28T19:00:00Z",
      data: { membershipId: "mem_1", invoiceId: "inv_1", bookingsCancelled: 0 },
    });
    // Channels on: sent now, not deferred.
    const on = shouldDeliver(suspended, prefs(), DUBAI_MIDNIGHT);
    for (const ch of ["push", "email"] as const)
      expect(decision(on, ch)).toMatchObject({ action: "send", reason: "enabled" });
    // An ordinary payments notice at the same moment still waits for the morning.
    const ordinary = notificationIntent("payments", "invoice_issued", {
      dedupeKey: "ii:inv_2",
      recipientUserId: "usr_g1",
      title: "New invoice",
      body: "An invoice is ready.",
      createdAt: "2026-09-28T19:00:00Z",
      data: { invoiceId: "inv_2", amountMinor: 45000, currency: "AED", dueOn: "2026-10-05" },
    });
    expect(decision(shouldDeliver(ordinary, prefs(), DUBAI_MIDNIGHT), "push")).toMatchObject({
      action: "defer",
      reason: "quiet_hours",
    });
  });

  it("push without OS permission is skipped, even when mandatory", () => {
    expect(
      decision(shouldDeliver(pickup, prefs(), DUBAI_AFTERNOON, { pushPermitted: false }), "push")
        .reason,
    ).toBe("no_push_permission");
  });
});

describe("per-child settings", () => {
  it("override the guardian's matrix for one child only", () => {
    const p = prefs();
    p.children.ath_1 = { matrix: { rsvp: { push: false } } };
    expect(decision(shouldDeliver(rsvp(), p, DUBAI_AFTERNOON), "push")).toMatchObject({
      action: "skip",
      reason: "muted",
    });
    expect(
      decision(shouldDeliver(rsvp({ athleteId: "ath_2" }), p, DUBAI_AFTERNOON), "push").action,
    ).toBe("send");
  });

  it("a child override can turn a channel on", () => {
    const p = prefs();
    p.matrix.rsvp.email = false;
    p.children.ath_1 = { matrix: { rsvp: { email: true } } };
    expect(decision(shouldDeliver(rsvp(), p, DUBAI_AFTERNOON), "email").action).toBe("send");
  });

  it("pausing a child mutes everything non-mandatory about them", () => {
    const p = prefs();
    p.children.ath_1 = { paused: true };
    const plan = shouldDeliver(rsvp(), p, DUBAI_AFTERNOON);
    expect(decision(plan, "in_app")).toMatchObject({ action: "skip", reason: "child_paused" });
    expect(decision(plan, "push").reason).toBe("child_paused");
  });
});

describe("digest", () => {
  it("routes digest-mode categories to the next digest time", () => {
    const p = prefs({ mode: { ...prefs().mode, rsvp: "digest" } });
    const plan = shouldDeliver(rsvp(), p, DUBAI_AFTERNOON); // 16:00 Dubai, digest at 18:00
    expect(decision(plan, "email").action).toBe("skip"); // rsvp email off by default
    expect(decision(plan, "push")).toMatchObject({
      action: "digest",
      sendAt: "2026-09-28T14:00:00.000Z",
    });
    expect(decision(plan, "in_app").action).toBe("send");
  });

  it("batches per recipient × channel × time, grouped by category, deduped", () => {
    const sendAt = "2026-09-28T14:00:00.000Z";
    const a = rsvp();
    const b = rsvp({ dedupeKey: "rsvp:evt_2", createdAt: "2026-09-28T09:00:00Z" });
    const c = notificationIntent("progress", "report_ready", {
      dedupeKey: "rep:1",
      recipientUserId: "usr_g1",
      title: "Report",
      body: "Term report",
      createdAt: "2026-09-28T08:00:00Z",
      data: { reportId: "r1", athleteId: "ath_1" },
    });
    const other = rsvp({ recipientUserId: "usr_g2" });
    const batches = batchDigests([
      { intent: a, channel: "email", sendAt },
      { intent: a, channel: "email", sendAt },
      { intent: b, channel: "email", sendAt },
      { intent: c, channel: "email", sendAt },
      { intent: other, channel: "email", sendAt },
    ]);
    expect(batches).toHaveLength(2);
    const g1 = batches.find((x) => x.recipientUserId === "usr_g1")!;
    expect(g1.count).toBe(3);
    expect(g1.sections.map((s) => s.category)).toEqual(["rsvp", "progress"]);
    expect(g1.sections[0]!.items.map((i) => i.dedupeKey)).toEqual([
      "rsvp:evt_2",
      "rsvp:evt_1:usr_g1",
    ]);
  });
});

describe("inbox, deep links, actions", () => {
  it("materialises a notification with deep link and safe actions", () => {
    const n = toNotification(rsvp(), "ntf_1");
    expect(n.deepLink).toEqual({ mobile: "/events/evt_1", console: "/schedule/events/evt_1" });
    expect(n.actions.map((a) => a.kind)).toEqual(["rsvp_going", "rsvp_not_going"]);
    const pay = toNotification(failedPayment, "ntf_2");
    expect(pay.mandatory).toBe(true);
    expect(pay.actions).toEqual([{ kind: "pay", label: "Pay", navigates: true }]);
    // Marketing carries its preference link (spec 048, 6.2).
    expect(deepLinkFor({ category: "marketing", kind: "promotion", data: {} })?.mobile).toBe(
      "/notifications/preferences",
    );
    expect(inlineActionsFor({ category: "messages", kind: "message", data: {} })).toEqual([]);
  });

  it("folders: archived hides from unread/read", () => {
    const items = [
      { readAt: null, archivedAt: null },
      { readAt: "x", archivedAt: null },
      { readAt: null, archivedAt: "y" },
    ];
    expect(unreadCount(items)).toBe(1);
    expect(items.filter((n) => inFolder(n, "archived"))).toHaveLength(1);
    expect(items.filter((n) => inFolder(n, "all"))).toHaveLength(2);
  });

  it("describes an audience", () => {
    expect(describeAudience({ scopeIds: [], teamIds: [], personas: [] })).toBe(
      "Everyone in the whole academy",
    );
    expect(
      describeAudience(
        { scopeIds: ["scp_1"], teamIds: ["tea_1"], personas: ["guardian"] },
        { tea_1: "U12 Girls" },
      ),
    ).toBe("Guardians in U12 Girls");
  });
});

describe("delivery log", () => {
  const base: DeliveryRecord = {
    id: "dlv_1",
    notificationId: "ntf_1",
    recipientUserId: "usr_g1",
    channel: "email",
    status: "queued",
    attempts: [],
    providerRef: null,
    nextRetryAt: null,
    lastError: null,
    createdAt: "2026-09-28T10:00:00Z",
  };
  const now = new Date("2026-09-28T10:00:00Z");

  it("enforces state transitions", () => {
    expect(canTransition("queued", "sent")).toBe(true);
    expect(canTransition("sent", "delivered")).toBe(true);
    expect(canTransition("delivered", "failed")).toBe(false);
    expect(canTransition("bounced", "queued")).toBe(false);
    expect(() => recordDelivery({ ...base, status: "delivered" }, "sent", now)).toThrow();
  });

  it("knows the sending state a dispatcher claims a row in", () => {
    expect(DELIVERY_STATUSES).toContain("sending");
    expect(canTransition("queued", "sending")).toBe(true);
    expect(canTransition("failed", "sending")).toBe(true);
    for (const to of ["sent", "skipped", "failed", "bounced"] as const)
      expect(canTransition("sending", to)).toBe(true);
    expect(canTransition("sending", "delivered")).toBe(false);
    expect(canTransition("sent", "sending")).toBe(false);
    expect(canTransition("delivered", "sending")).toBe(false);
    // The outcome of a claimed send is recorded straight from `sending`.
    const done = recordDelivery({ ...base, status: "sending" }, "sent", now, { providerRef: "p" });
    expect(done.status).toBe("sent");
  });

  it("retries failures with backoff until exhausted; bounces are terminal", () => {
    let r = recordDelivery(base, "failed", now, { error: "timeout" });
    expect(r.nextRetryAt).toBe("2026-09-28T10:01:00.000Z");
    r = recordDelivery(recordDelivery(r, "queued", now), "failed", now, { error: "timeout" });
    expect(r.nextRetryAt).toBe("2026-09-28T10:05:00.000Z");
    const exhausted = {
      ...r,
      attempts: Array.from({ length: 5 }, () => ({ at: "x", status: "failed" as const })),
    };
    expect(nextRetryAt(exhausted, now)).toBeNull();
    const bounced = recordDelivery(base, "bounced", now, { error: "mailbox unavailable" });
    expect(bounced.nextRetryAt).toBeNull();
    expect(bounced.lastError).toBe("mailbox unavailable");
  });
});

describe("documents & forms category", () => {
  const expiring = notificationIntent("documents", "document_expiring", {
    dedupeKey: "document_expiring:doc_1:7:usr_g1",
    recipientUserId: "usr_g1",
    athleteId: "ath_1",
    title: "Passport expires in 7 days",
    body: "Upload a new copy",
    createdAt: "2026-09-28T10:00:00Z",
    data: { documentId: "doc_1", athleteId: "ath_1", expiresOn: "2026-10-05", threshold: 7 },
  });

  it("is its own non-mandatory category with in-app, push and email on by default", () => {
    expect(CATEGORY_INFO.documents.mandatory).toBe(false);
    expect(isMandatory(expiring)).toBe(false);
    expect(defaultMatrix().documents).toEqual({
      in_app: true,
      push: true,
      email: true,
      sms: false,
      whatsapp: false,
    });
    expect(isLockedCell("documents", "push")).toBe(false);
  });

  it("muting announcements does not mute document reminders", () => {
    const p = prefs();
    p.matrix.announcements = {
      in_app: false,
      push: false,
      email: false,
      sms: false,
      whatsapp: false,
    };
    const plan = shouldDeliver(expiring, p, DUBAI_AFTERNOON);
    expect(decision(plan, "push").action).toBe("send");
    expect(decision(plan, "email").action).toBe("send");
  });

  it("can itself be muted, and follows quiet hours", () => {
    const p = prefs();
    p.matrix.documents = { ...p.matrix.documents, push: false };
    expect(decision(shouldDeliver(expiring, p, DUBAI_AFTERNOON), "push").action).not.toBe("send");
    expect(decision(shouldDeliver(expiring, prefs(), DUBAI_MIDNIGHT), "push").action).not.toBe(
      "send",
    );
  });

  it("deep-links to documents and the signing screen", () => {
    expect(deepLinkFor({ category: "documents", kind: "document_expiring", data: {} })).toEqual({
      mobile: "/documents",
      console: "/people/documents?tab=expiring",
    });
    expect(
      deepLinkFor({
        category: "documents",
        kind: "signature_requested",
        data: { requestId: "sgr_1" },
      }),
    ).toEqual({ mobile: "/documents/sign/sgr_1", console: "/people/documents?tab=signatures" });
  });
});

describe("push tap payload", () => {
  // The push `data` is { notificationId, deepLink: mobile path } (spec 050, 16.4): the path may
  // carry ids, never a child's name, even when the intent's data holds one.
  it("never puts a name into a mobile deep link", () => {
    const named = "Zara Haddad";
    const data = {
      athleteId: "ath_1",
      eventId: "evt_1",
      fixtureId: "fix_1",
      invoiceId: "inv_1",
      orderId: "ord_1",
      requestId: "req_1",
      threadId: "thr_1",
      caseId: "case_1",
      ticketId: "tkt_1",
      link: "/x",
      athleteName: named,
      childName: named,
      firstName: "Zara",
      name: named,
      displayName: named,
      title: named,
    };
    const keys = Object.keys(DEEP_LINKS);
    expect(keys.length).toBeGreaterThan(10);
    for (const key of keys) {
      const [category, kind] = key.split(".") as [NotificationCategory, string];
      const mobile = deepLinkFor({ category, kind, data })?.mobile ?? "";
      expect(mobile, key).not.toMatch(/Zara|Haddad/);
    }
  });
});

describe("categories of a module that is off (review 2026-11-12, F5)", () => {
  it("the community category is not offered while the community module is off", () => {
    const off = () => false;
    expect(notificationCategoryOffered("community", off)).toBe(false);
    expect(NOTIFICATION_CATEGORIES.filter((c) => notificationCategoryOffered(c, off))).toEqual(
      NOTIFICATION_CATEGORIES.filter((c) => c !== "community"),
    );
  });

  it("every category is offered once it is on, and it asks about the community module only", () => {
    const asked: string[] = [];
    const on = (m: string) => {
      asked.push(m);
      return true;
    };
    expect(NOTIFICATION_CATEGORIES.every((c) => notificationCategoryOffered(c, on))).toBe(true);
    expect(asked).toEqual(["community"]);
    expect(NOTIFICATION_CATEGORY_MODULES).toEqual({ community: "community" });
  });
});

describe("child-safety notices (never metered, never blocked by a plan allowance)", () => {
  const k = (key: string) => {
    const [category, kind] = key.split(".");
    return { category, kind } as Pick<NotificationIntent, "category" | "kind">;
  };

  it("are every safeguarding kind and the incident reports that follow the safeguarding rules", () => {
    for (const key of [
      "safeguarding.emergency_alert",
      "safeguarding.pickup_notice",
      "safeguarding.pickup_blocked",
      "safeguarding.late_pickup",
      "safeguarding.concern_raised",
      "safeguarding.welfare_check",
      "safeguarding.incident_reported",
      "staff.incident_reported_staff",
      "community.safety_review",
    ])
      expect(isChildSafetyNotice(k(key))).toBe(true);
  });

  it("leave out account security, billing, marketing and everyday notices", () => {
    for (const key of [
      "account.new_sign_in",
      "account.password_changed",
      "payments.payment_failed",
      "payments.membership_suspended",
      "marketing.promotion",
      "schedule.session_changed",
      "staff.approval_requested",
    ])
      expect(isChildSafetyNotice(k(key))).toBe(false);
  });

  it("are the urgent set without the account category", () => {
    for (const key of [
      "safeguarding.pickup_notice",
      "staff.incident_reported_staff",
      "account.new_sign_in",
    ])
      expect(isUrgent(k(key))).toBe(isChildSafetyNotice(k(key)) || key.startsWith("account."));
  });
});

describe("billing-exempt notices (the owner's never-metered list)", () => {
  const keys = Object.keys(TEXT_POLICY);
  const k = (key: string) => {
    const [category, kind] = key.split(".");
    return { category, kind } as Pick<NotificationIntent, "category" | "kind">;
  };

  it("pins, over every typed kind, exactly which are never metered or blocked", () => {
    const exempt = keys.filter((key) => isBillingExemptNotice(k(key))).sort();
    expect(exempt).toEqual(
      [
        "account.access_changed",
        // ACA-2768: a member's own recovery notices are account security notices (owner, 15 Nov).
        "account.member_recovery_completed",
        "account.member_recovery_requested",
        "account.new_sign_in",
        "account.password_changed",
        "attendance.checked_in",
        "attendance.marked_absent",
        "attendance.marked_late",
        "attendance.session_update",
        "community.safety_review",
        "safeguarding.concern_raised",
        "safeguarding.concern_update",
        "safeguarding.emergency_alert",
        "safeguarding.incident_reported",
        "safeguarding.late_pickup",
        "safeguarding.pickup_blocked",
        "safeguarding.pickup_notice",
        "safeguarding.welfare_check",
        "staff.incident_reported_staff",
      ].sort(),
    );
    // Every child-safety notice is exempt; the attendance ones are exempt without being urgent.
    const safety = keys.filter((key) => isChildSafetyNotice(k(key)));
    expect(safety.filter((key) => !isBillingExemptNotice(k(key)))).toEqual([]);
  });

  it("leaves isUrgent exactly as it was for every typed kind (attendance stays non-urgent)", () => {
    const incident = new Set(["staff.incident_reported_staff", "community.safety_review"]);
    for (const key of keys) {
      const was =
        key.startsWith("safeguarding.") || key.startsWith("account.") || incident.has(key);
      expect(isUrgent(k(key)), key).toBe(was);
    }
    expect(isUrgent(k("attendance.session_update"))).toBe(false);
    expect(isMandatory(k("attendance.checked_in"))).toBe(false);
  });
});

describe("needsYouDeadline: a bare day ends in the academy's time zone (FU-NR04-1)", () => {
  it("ends at 23:59:59.999 academy time, not UTC", () => {
    // Dubai is UTC+4: the 21st ends at 19:59:59.999 UTC.
    expect(endOfDayIn("2026-11-21", "Asia/Dubai")).toBe(Date.parse("2026-11-21T19:59:59.999Z"));
    expect(endOfDayIn("2026-11-21", "UTC")).toBe(Date.parse("2026-11-21T23:59:59.999Z"));
    // A zone behind UTC ends later in UTC.
    expect(endOfDayIn("2026-11-21", "America/New_York")).toBe(
      Date.parse("2026-11-22T04:59:59.999Z"),
    );
    // A DST day: London on 2026-03-29 (clocks go forward) ends at 22:59:59.999 UTC.
    expect(endOfDayIn("2026-03-29", "Europe/London")).toBe(Date.parse("2026-03-29T22:59:59.999Z"));
  });
  it("uses the zone it is given; an exact time is kept; UTC by default", () => {
    const data = { dueOn: "2026-11-21" };
    expect(needsYouDeadline("payments", "invoice_issued", data, "Asia/Dubai")).toBe(
      "2026-11-21T19:59:59.999Z",
    );
    expect(needsYouDeadline("payments", "invoice_issued", data)).toBe("2026-11-21T23:59:59.999Z");
    expect(
      needsYouDeadline(
        "payments",
        "invoice_issued",
        { dueOn: "2026-11-21T08:00:00Z" },
        "Asia/Dubai",
      ),
    ).toBe("2026-11-21T08:00:00.000Z");
  });
});
