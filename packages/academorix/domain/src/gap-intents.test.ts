import { describe, expect, it } from "vitest";

import {
  approvalDecidedIntent,
  assessmentPublishedIntents,
  bookingIntents,
  caseUpdatedIntents,
  closureIntent,
  disputeOpenedIntents,
  documentUpdateIntents,
  expenseIntent,
  injuryStatusIntents,
  inviteAcceptedIntent,
  invoiceVoidedIntent,
  membershipPausedIntent,
  operatorActionIntent,
  organizationMemberIntent,
  planCancelledIntent,
  privateSessionIntents,
  returnToPlayIntents,
  roleChangedIntent,
  subscriptionPaymentFailedIntent,
  transferIntents,
  trialEndedIntent,
} from "./gap-intents";
import {
  defaultPreference,
  isMandatory,
  shouldDeliver,
  type NotificationChannel,
  type NotificationIntent,
} from "./notifications";
import { DETAIL_FREE_KINDS, KIND_CHANNELS, kindChannels, kindKeyOf } from "./notification-policy";

const AT = "2026-11-11T10:00:00.000Z";
const U1 = "usr_01JUSERONE000000000000000";
const U2 = "usr_01JUSERTWO000000000000000";
const ATH = "ath_01JATHLETE0000000000000000";
const NOW = new Date("2026-11-11T10:00:00.000Z"); // 14:00 in Dubai: outside quiet hours

/** One of every intent the gaps audit added, with a child's name nowhere to be passed. */
const all = (): NotificationIntent[] => [
  trialEndedIntent({ recipientUserId: U1, tenantKey: "ten_1", endedAt: AT }),
  subscriptionPaymentFailedIntent({ recipientUserId: U1, unpaidSince: AT }),
  ...(["trial_extended", "plan_changed", "credit_applied", "went_live"] as const).map((action) =>
    operatorActionIntent({
      recipientUserId: U1,
      dedupeKey: `${action}:1`,
      action,
      plan: "growth",
      trialEndsAt: "2026-12-01T00:00:00.000Z",
      amountMinor: 10000,
      currency: "AED",
      at: AT,
    }),
  ),
  closureIntent({
    recipientUserId: U1,
    dedupeKey: "e:1",
    change: "started",
    eraseAfter: AT,
    at: AT,
  }),
  closureIntent({ recipientUserId: U1, dedupeKey: "e:2", change: "cancelled", at: AT }),
  ...(["granted", "changed", "revoked"] as const).map((change) =>
    roleChangedIntent({
      recipientUserId: U1,
      dedupeKey: change,
      change,
      role: "head_coach",
      at: AT,
    }),
  ),
  inviteAcceptedIntent({
    recipientUserId: U1,
    inviteId: "sinv_1",
    inviteeName: "Dana Haddad",
    role: "coach",
    at: AT,
  }),
  approvalDecidedIntent({ recipientUserId: U1, approvalId: "apr_1", outcome: "approved", at: AT }),
  ...(["requested", "proposed", "accepted", "cancelled", "no_show"] as const).flatMap((change) =>
    privateSessionIntents({
      bookingId: "pvb_1",
      dedupeKey: `pb.${change}:1`,
      change,
      startsAt: AT,
      guardianUserIds: [U1],
      coachUserIds: [U2],
      at: AT,
    }),
  ),
  ...(["confirmed", "cancelled"] as const).flatMap((kind) =>
    bookingIntents({
      kind,
      bookingId: "bk_1",
      dedupeKey: `bk.${kind}:1`,
      eventId: "evt_1",
      title: "U10 training",
      startsAt: AT,
      athleteId: ATH,
      guardianUserIds: [U1],
      at: AT,
    }),
  ),
  ...assessmentPublishedIntents({
    assessmentId: "asm_1",
    athleteId: ATH,
    recipientUserIds: [U1],
    at: AT,
  }),
  ...disputeOpenedIntents({
    disputeId: "dsp_1",
    amountMinor: 25000,
    currency: "AED",
    dueBy: "2026-11-20T00:00:00.000Z",
    recipientUserIds: [U1],
    at: AT,
  }),
  invoiceVoidedIntent({ recipientUserId: U1, invoiceId: "inv_1", athleteId: ATH, at: AT }),
  planCancelledIntent({ recipientUserId: U1, planId: "pln_1", at: AT }),
  membershipPausedIntent({
    recipientUserId: U1,
    membershipId: "mem_1",
    athleteId: ATH,
    from: "2026-11-15",
    until: "2026-11-29",
    at: AT,
  }),
  ...(["approved", "rejected", "paid"] as const).map((change) =>
    expenseIntent({ recipientUserId: U1, expenseId: "exp_1", change, at: AT }),
  ),
  ...(["step", "cleared"] as const).flatMap((status) =>
    returnToPlayIntents({
      recordId: "inc_1:1",
      athleteId: ATH,
      status,
      recipientUserIds: [U1, U2],
      at: AT,
    }),
  ),
  ...injuryStatusIntents({
    recordId: "inj_1",
    athleteId: ATH,
    status: "injured",
    recipientUserIds: [U1],
    at: AT,
  }),
  ...(["signed", "uploaded"] as const).flatMap((change) =>
    documentUpdateIntents({
      documentId: "doc_1",
      athleteId: ATH,
      change,
      recipientUserIds: [U1],
      at: AT,
    }),
  ),
  ...caseUpdatedIntents({ caseId: "case_1", version: 3, recipientUserIds: [U1], at: AT }),
  organizationMemberIntent({
    recipientUserId: U1,
    memberId: "acm_1",
    change: "added",
    role: "admin",
    at: AT,
  }),
  organizationMemberIntent({ recipientUserId: U1, memberId: "acm_1", change: "removed", at: AT }),
  ...(["requested", "approved", "declined"] as const).flatMap((change) =>
    transferIntents({
      transferId: "trf_1",
      change,
      teamName: "U12",
      athleteId: ATH,
      recipientUserIds: [U1],
      at: AT,
    }),
  ),
];

describe("gap intents: copy and privacy", () => {
  it("builds one intent per case, each with a title and a body of at most 90 characters", () => {
    const intents = all();
    expect(intents.length).toBeGreaterThan(40);
    for (const i of intents) {
      expect(i.title.length, i.kind).toBeGreaterThan(0);
      expect(i.body.length, `${i.kind}: ${i.body}`).toBeLessThanOrEqual(90);
    }
  });

  it("a person who is both guardian and coach gets one private-session notice", () => {
    const intents = privateSessionIntents({
      bookingId: "pvb_1",
      dedupeKey: "k",
      change: "accepted",
      startsAt: AT,
      guardianUserIds: [U1, U1],
      coachUserIds: [U1, U2],
      at: AT,
    });
    expect(intents.map((i) => i.recipientUserId).sort()).toEqual([U1, U2].sort());
    expect(new Set(intents.map((i) => i.dedupeKey)).size).toBe(2);
  });

  it("special-category notices carry no name, label, diagnosis or detail", () => {
    const special = all().filter((i) =>
      (DETAIL_FREE_KINDS as readonly string[]).includes(kindKeyOf(i)),
    );
    expect(special.length).toBeGreaterThan(5);
    for (const i of special) {
      const text = JSON.stringify([i.title, i.body, i.data]);
      expect(text, i.kind).not.toMatch(
        /athleteFirstName|documentLabel|diagnos|concuss|sprain|clinician|reference|restriction/i,
      );
      expect(Object.keys(i.data).sort().join(), i.kind).toMatch(
        /^(athleteId,)?(change|status|caseId|concernId|documentId|athleteId)/,
      );
    }
    // A case notice never ties a child to the push.
    const c = caseUpdatedIntents({
      caseId: "case_1",
      version: 1,
      recipientUserIds: [U1],
      at: AT,
    })[0]!;
    expect(c.athleteId ?? null).toBeNull();
    expect(c.body).not.toMatch(/ath_/);
  });

  it("dedupe keys are built on the record and the recipient: a redelivery notifies once", () => {
    const a = returnToPlayIntents({
      recordId: "r:1",
      athleteId: ATH,
      status: "step",
      recipientUserIds: [U1],
      at: AT,
    });
    const b = returnToPlayIntents({
      recordId: "r:1",
      athleteId: ATH,
      status: "step",
      recipientUserIds: [U1],
      at: AT,
    });
    expect(a[0]!.dedupeKey).toBe(b[0]!.dedupeKey);
    const next = returnToPlayIntents({
      recordId: "r:2",
      athleteId: ATH,
      status: "step",
      recipientUserIds: [U1],
      at: AT,
    });
    expect(next[0]!.dedupeKey).not.toBe(a[0]!.dedupeKey);
    // Recipients are de-duplicated and blanks dropped.
    expect(
      assessmentPublishedIntents({
        assessmentId: "a",
        athleteId: ATH,
        recipientUserIds: [U1, U1, ""],
        at: AT,
      }),
    ).toHaveLength(1);
  });

  it("the operator credit names the amount; the role notice names the role key only", () => {
    const credit = operatorActionIntent({
      recipientUserId: U1,
      dedupeKey: "c",
      action: "credit_applied",
      amountMinor: 10000,
      currency: "AED",
      at: AT,
    });
    expect(credit.body).toMatch(/100/);
    const role = roleChangedIntent({
      recipientUserId: U1,
      dedupeKey: "g",
      change: "granted",
      role: "front_desk",
      at: AT,
    });
    expect(role.body).toContain("front desk");
    expect(role.data).toEqual({ change: "granted", role: "front_desk" });
  });
});

describe("channel policy per kind", () => {
  const channelsFor = (i: NotificationIntent): NotificationChannel[] =>
    shouldDeliver(i, defaultPreference(U1), NOW, {
      pushPermitted: true,
      channelAvailable: { sms: false, whatsapp: false },
    })
      .decisions.filter((d) => d.action === "send")
      .map((d) => d.channel);

  it("every kind has a row, in-app is always allowed, nothing is sms or whatsapp by default", () => {
    for (const [key, channels] of Object.entries(KIND_CHANNELS)) {
      expect(channels, key).toContain("in_app");
      expect(channels, key).not.toContain("sms");
      expect(channels, key).not.toContain("whatsapp");
    }
  });

  it("special-category kinds never email", () => {
    for (const key of DETAIL_FREE_KINDS) expect(KIND_CHANNELS[key], key).not.toContain("email");
  });

  it("marketing never pushes; financial and account matters email; time-sensitive things push", () => {
    expect(KIND_CHANNELS["marketing.promotion"]).not.toContain("push");
    for (const k of [
      "payments.dispute_opened",
      "payments.invoice_voided",
      "payments.plan_cancelled",
      "payments.membership_paused",
      "account.trial_ended",
      "account.subscription_payment_failed",
      "account.operator_action",
      "account.closure_update",
      "account.role_changed",
    ] as const)
      expect(KIND_CHANNELS[k], k).toContain("email");
    for (const k of [
      "schedule.booking_confirmed",
      "schedule.private_session_update",
      "staff.approval_decided",
      "progress.assessment_published",
      "progress.return_to_play_update",
    ] as const)
      expect(KIND_CHANNELS[k], k).toContain("push");
  });

  it("applies the cap: a family notice that only allows in-app and push never emails", () => {
    const booking = bookingIntents({
      kind: "confirmed",
      bookingId: "b",
      dedupeKey: "d",
      eventId: "e",
      title: "t",
      startsAt: AT,
      athleteId: ATH,
      guardianUserIds: [U1],
      at: AT,
    })[0]!;
    expect(channelsFor(booking).sort()).toEqual(["in_app", "push"]);
    const rtp = returnToPlayIntents({
      recordId: "r",
      athleteId: ATH,
      status: "cleared",
      recipientUserIds: [U1],
      at: AT,
    })[0]!;
    expect(channelsFor(rtp).sort()).toEqual(["in_app", "push"]);
  });

  it("billing notices go in-app and by email, even for a person who muted push", () => {
    const trial = trialEndedIntent({ recipientUserId: U1, tenantKey: "t", endedAt: AT });
    expect(channelsFor(trial).sort()).toEqual(["email", "in_app"]);
    const dispute = disputeOpenedIntents({
      disputeId: "d",
      amountMinor: 100,
      currency: "AED",
      dueBy: AT,
      recipientUserIds: [U1],
      at: AT,
    })[0]!;
    expect(channelsFor(dispute).sort()).toEqual(["email", "in_app"]);
  });

  it("mandatory kinds stay mandatory and an intent's own channels still win", () => {
    expect(isMandatory({ category: "safeguarding", kind: "pickup_notice" })).toBe(true);
    expect(isMandatory({ category: "payments", kind: "membership_suspended" })).toBe(true);
    expect(isMandatory({ category: "account", kind: "trial_ended" })).toBe(true);
    expect(isMandatory({ category: "staff", kind: "incident_reported_staff" })).toBe(true);
    expect(kindChannels({ category: "safeguarding", kind: "concern_update" })).toEqual([
      "in_app",
      "push",
    ]);
    const i = trialEndedIntent({ recipientUserId: U1, tenantKey: "t", endedAt: AT });
    const narrowed = { ...i, channels: ["in_app"] as NotificationChannel[] };
    expect(channelsFor(narrowed)).toEqual(["in_app"]);
  });
});
