/**
 * @file gap-intents.test.ts
 * @description Purpose: Tests of the gap intent builders and the per-kind channel caps: copy, recipients, dedupe and privacy rules.
 * Boundary: pure; no service or database.
 * Runtime: vitest (node).
 * Governing contract: notification gaps audit 2026-11-11; ACA-2881; ACA-2885.
 */
import { describe, expect, it } from "vitest";

import { NO_LEAD_BODY, NO_LEAD_TITLE, noSafeguardingLeadIntents } from "../../safety/intents";

import {
  approvalDecidedIntent,
  assessmentPublishedIntents,
  bookingIntents,
  caseUpdatedIntents,
  closureIntent,
  disputeOpenedIntents,
  documentUpdateIntents,
  expenseIntent,
  INJURY_STATUS_WORDS,
  ORDER_NOTICE_STATUSES,
  RETURN_NOTICE_STATUSES,
  injuryStatusIntents,
  inviteAcceptedIntent,
  inviteExpiringIntent,
  invoiceVoidedIntent,
  membershipPausedIntent,
  operatorActionIntent,
  organizationBreakGlassIntent,
  organizationDomainLapsedIntent,
  organizationMemberIntent,
  planCancelledIntent,
  privateSessionIntents,
  requirementRequestedIntents,
  returnToPlayIntents,
  roleChangedIntent,
  safeguardingLeadConfirmIntents,
  safeguardingLeadExpiredIntents,
  safeguardingLeadNominationIntents,
  safeguardingLeadReplacedIntents,
  subscriptionPaymentFailedIntent,
  transferIntents,
  trialEndedIntent,
} from "../gap-intents";
import {
  deepLinkFor,
  defaultPreference,
  isMandatory,
  NOTIFICATION_CHANNELS,
  shouldDeliver,
  type NotificationCategory,
  type NotificationChannel,
  type NotificationIntent,
  type Preference,
} from "../../comms/notifications";
import {
  DETAIL_FREE_KINDS,
  KIND_CHANNELS,
  KIND_ONLY_EMAIL_KINDS,
  kindChannels,
  kindKeyOf,
  textRule,
} from "../../comms/notification-policy";

const AT = "2026-11-11T10:00:00.000Z";
const U1 = "usr_01JUSERONE000000000000000";
const U2 = "usr_01JUSERTWO000000000000000";
const ATH = "ath_01JATHLETE0000000000000000";
const NOW = new Date("2026-11-11T10:00:00.000Z"); // 14:00 in Dubai: outside quiet hours

/** One of every intent the gaps audit added, with a child's name nowhere to be passed. */
const all = (): NotificationIntent[] => [
  trialEndedIntent({ recipientUserId: U1, tenantKey: "ten_1", endedAt: AT }),
  subscriptionPaymentFailedIntent({ recipientUserId: U1, unpaidSince: AT }),
  ...(
    [
      "trial_extended",
      "plan_changed",
      "credit_applied",
      "went_live",
      "requirement_approved",
      "requirement_changes",
    ] as const
  ).map((action) =>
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
  inviteExpiringIntent({
    recipientUserId: U1,
    inviteId: "sinv_1",
    inviteeName: "Dana Haddad",
    role: "coach",
    expiresAt: "2026-11-13T10:00:00.000Z",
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
  organizationBreakGlassIntent({
    recipientUserId: U1,
    accountId: "acc_1",
    actorUserId: "usr_owner",
    at: AT,
  }),
  organizationDomainLapsedIntent({
    recipientUserId: U1,
    accountId: "acc_1",
    domain: "elitegroup.ae",
    people: 2,
    at: AT,
  }),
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
    const detailFree: readonly string[] = [...DETAIL_FREE_KINDS, ...KIND_ONLY_EMAIL_KINDS];
    const special = all().filter((i) => detailFree.includes(kindKeyOf(i)));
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

  it("a requirement decision names the item from its key and carries no reviewer text", () => {
    const approved = operatorActionIntent({
      recipientUserId: U1,
      dedupeKey: "requirement:1",
      action: "requirement_approved",
      requirement: "trade_licence",
      at: AT,
    });
    expect(approved.body).toBe("Academorix approved your trade licence.");
    expect(approved.data).toMatchObject({
      action: "requirement_approved",
      requirement: "trade_licence",
    });
    const changes = operatorActionIntent({
      recipientUserId: U1,
      dedupeKey: "requirement:2",
      action: "requirement_changes",
      requirement: "owner_identity",
      at: AT,
    });
    expect(changes.body).toContain("owner identity");
    expect(Object.keys(changes.data as object).sort()).toEqual(["action", "requirement"]);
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

describe("requirement requested (ACA-2444)", () => {
  it("one notice per owner / admin, the kind only, deduped per requirement", () => {
    const list = requirementRequestedIntents({
      requirementId: "vrq_1",
      kind: "trade_licence",
      recipientUserIds: ["usr_o", "usr_a", "usr_o"],
      at: AT,
    });
    expect(list.map((i) => i.recipientUserId)).toEqual(["usr_o", "usr_a"]);
    const [first] = list;
    expect(first).toMatchObject({
      category: "account",
      kind: "requirement_requested",
      dedupeKey: "requirement-requested:vrq_1:usr_o",
      title: "Document needed: trade licence",
      data: { requirementId: "vrq_1", kind: "trade_licence" },
    });
    expect(Object.keys(first!.data).sort()).toEqual(["kind", "requirementId"]);
  });

  it("an unknown kind reads as a document; nobody to tell is no notice", () => {
    const [i] = requirementRequestedIntents({
      requirementId: "vrq_2",
      kind: "something_new",
      recipientUserIds: ["usr_o"],
      at: AT,
    });
    expect(i!.title).toBe("Document needed: document");
    expect(
      requirementRequestedIntents({
        requirementId: "vrq_3",
        kind: "trade_licence",
        recipientUserIds: [],
        at: AT,
      }),
    ).toEqual([]);
  });
});

describe("naming the safeguarding lead (ACA-2881)", () => {
  const base = {
    nominationId: "dsn_1",
    nomineeUserId: "usr_n",
    nomineeName: "Reem Haddad",
    adminUserIds: ["usr_o", "usr_a", "usr_o", "usr_n"],
    at: AT,
  };

  it("an offer tells every owner and admin once, and the person asked on their own page", () => {
    const list = safeguardingLeadNominationIntents({ ...base, change: "offered" });
    expect(list.map((i) => i.recipientUserId)).toEqual(["usr_o", "usr_a", "usr_n"]);
    const nominee = list.at(-1);
    expect(nominee).toMatchObject({
      category: "account",
      kind: "safeguarding_lead_nomination",
      dedupeKey: "dsl-nomination:offered:dsn_1:usr_n",
      data: { change: "offered", nominationId: "dsn_1", position: "lead", forNominee: true },
    });
    expect(list[0]?.data).toEqual({
      change: "offered",
      nominationId: "dsn_1",
      position: "lead",
      forNominee: false,
    });
    expect(list[0]?.body).toContain("Reem Haddad");
  });

  it("acceptance and decline go to owners and admins only; a cancel also tells the person asked", () => {
    for (const change of ["accepted", "declined"] as const)
      expect(
        safeguardingLeadNominationIntents({ ...base, change }).map((i) => i.recipientUserId),
      ).toEqual(["usr_o", "usr_a"]);
    expect(
      safeguardingLeadNominationIntents({ ...base, change: "cancelled" }).map(
        (i) => i.recipientUserId,
      ),
    ).toEqual(["usr_o", "usr_a", "usr_n"]);
  });

  it("carries ids and a status word only, never case data, and fits a locked screen", () => {
    for (const change of ["offered", "accepted", "declined", "cancelled"] as const)
      for (const i of safeguardingLeadNominationIntents({ ...base, change })) {
        expect(Object.keys(i.data).sort()).toEqual([
          "change",
          "forNominee",
          "nominationId",
          "position",
        ]);
        expect(i.body.length).toBeLessThanOrEqual(90);
        expect(`${i.title} ${i.body}`).not.toMatch(/case|concern|child|athlete/i);
        expect(i.athleteId ?? null).toBeNull();
      }
  });
});

describe("the deputy and Change (ACA-2886)", () => {
  const base = {
    nominationId: "dsn_2",
    nomineeUserId: "usr_d",
    nomineeName: "Omar Saleh",
    adminUserIds: ["usr_o"],
    at: AT,
  };

  it("a deputy request says deputy to the owners and to the person asked", () => {
    const list = safeguardingLeadNominationIntents({
      ...base,
      change: "offered",
      position: "deputy",
    });
    expect(list.map((i) => i.title)).toEqual([
      "Deputy safeguarding lead asked",
      "You were asked to be the deputy safeguarding lead",
    ]);
    for (const i of list) expect(i.data).toMatchObject({ position: "deputy" });
    const accepted = safeguardingLeadNominationIntents({
      ...base,
      change: "accepted",
      position: "deputy",
    });
    expect(accepted[0]?.body).toBe("Omar Saleh accepted and is now the deputy safeguarding lead.");
  });

  it("without a position it reads as the lead, exactly as before", () => {
    const list = safeguardingLeadNominationIntents({ ...base, change: "accepted" });
    expect(list[0]?.title).toBe("Safeguarding lead named");
    expect(list[0]?.body).toBe("Omar Saleh accepted and is now a safeguarding lead.");
  });

  it("the person replaced is told once, with the new holder's name and no case data", () => {
    const list = safeguardingLeadReplacedIntents({
      nominationId: "dsn_3",
      position: "lead",
      replacedUserId: "usr_old",
      newHolderName: "Mona Saeed",
      at: AT,
    });
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({
      recipientUserId: "usr_old",
      category: "account",
      kind: "safeguarding_lead_nomination",
      dedupeKey: "dsl-nomination:replaced:dsn_3:usr_old",
      title: "You are no longer the safeguarding lead",
      data: { change: "replaced", nominationId: "dsn_3", position: "lead", forNominee: false },
    });
    expect(list[0]?.body).toContain("Mona Saeed");
    expect(list[0]?.body.length).toBeLessThanOrEqual(90);
    expect(`${list[0]?.title} ${list[0]?.body}`).not.toMatch(/case|concern|child|athlete/i);
    expect(
      safeguardingLeadReplacedIntents({
        nominationId: "dsn_4",
        position: "deputy",
        replacedUserId: "usr_dep",
        newHolderName: " ",
        at: AT,
      })[0]?.title,
    ).toBe("You are no longer the deputy safeguarding lead");
  });
});

describe("safeguarding lead hardening (ACA-2885)", () => {
  it("a request that ran out tells the person who asked, once, with no case data", () => {
    const list = safeguardingLeadExpiredIntents({
      nominationId: "dsn_1",
      nominatorUserId: "usr_o",
      nomineeName: "Reem Haddad",
      at: AT,
    });
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({
      recipientUserId: "usr_o",
      category: "account",
      kind: "safeguarding_lead_nomination",
      dedupeKey: "dsl-nomination:expired:dsn_1:usr_o",
      data: { change: "expired", nominationId: "dsn_1", forNominee: false },
    });
    expect(list[0]?.body).toContain("Reem Haddad");
    expect(list[0]?.body.length).toBeLessThanOrEqual(90);
    expect(`${list[0]?.title} ${list[0]?.body}`).not.toMatch(/case|concern|child|athlete/i);
  });

  it("a confirmation wanted goes to each owner once; confirmed goes to the person refused", () => {
    const need = safeguardingLeadConfirmIntents({
      confirmationId: "dgc_1",
      change: "confirm_needed",
      subjectName: "Reem Haddad",
      recipientUserIds: ["usr_o1", "usr_o2", "usr_o1"],
      forNominee: false,
      at: AT,
    });
    expect(need.map((i) => i.recipientUserId)).toEqual(["usr_o1", "usr_o2"]);
    expect(need[0]).toMatchObject({
      dedupeKey: "dsl-confirmation:confirm_needed:dgc_1:usr_o1",
      data: { change: "confirm_needed", confirmationId: "dgc_1", forNominee: false },
    });
    const done = safeguardingLeadConfirmIntents({
      confirmationId: "dgc_1",
      change: "confirmed",
      subjectName: "Reem Haddad",
      recipientUserIds: ["usr_n"],
      forNominee: true,
      at: AT,
    });
    expect(done).toHaveLength(1);
    expect(done[0]?.data).toEqual({
      change: "confirmed",
      confirmationId: "dgc_1",
      forNominee: true,
    });
    for (const i of [...need, ...done]) {
      expect(Object.keys(i.data).sort()).toEqual(["change", "confirmationId", "forNominee"]);
      expect(i.body.length).toBeLessThanOrEqual(90);
      expect(`${i.title} ${i.body}`).not.toMatch(/case|concern|child|athlete/i);
      expect(i.athleteId ?? null).toBeNull();
    }
  });
});

/** The kinds the gaps audit added: the only ones the cap may list. */
const ADDED_KINDS = [
  "account.no_safeguarding_lead",
  "schedule.private_session_update",
  "schedule.booking_confirmed",
  "schedule.booking_cancelled",
  "progress.return_to_play_update",
  "progress.injury_status",
  "payments.invoice_voided",
  "payments.plan_cancelled",
  "payments.membership_paused",
  "announcements.transfer_update",
  "documents.document_update",
  "staff.approval_decided",
  "staff.expense_decided",
  "staff.expense_paid",
  "staff.card_suggestion_proposed",
  "staff.showcase_render_ready",
  "staff.showcase_render_failed",
  "staff.showcase_taken_down",
  "staff.message_reported",
  "staff.website_profile_asked",
  "staff.website_quote_answered",
  "documents.quote_permission_asked",
  "staff.video_analysis_ready",
  "staff.video_analysis_failed",
  "staff.staff_photo_waiting",
  "staff.staff_photo_approved",
  "staff.staff_photo_rejected",
  "staff.member_recovery_requested",
  // ACA-2768 fix round 1: a member's own recovery notices (in-app, push and their number).
  "account.member_recovery_requested",
  "account.member_recovery_completed",
  "account.trial_ended",
  "account.subscription_payment_failed",
  "account.operator_action",
  "account.closure_update",
  "account.role_changed",
  "account.invite_accepted",
  "account.invite_expiring",
  "account.organization_member_changed",
  "account.ownership_transfer",
  "account.organization_break_glass",
  "account.organization_domain_lapsed",
  "account.requirement_requested",
  // ACA-2901 f4: the email-unlock notice, in-app here (identity mails it with its link).
  "account.email_unlock",
  "account.safeguarding_lead_nomination",
];

/** Every safeguarding kind: all were mandatory on in-app + push + email before the audit. */
const SAFEGUARDING_KINDS = [
  "pickup_notice",
  "incident_reported",
  "concern_update",
  "welfare_check",
  "pickup_blocked",
  "late_pickup",
  "emergency_alert",
  "concern_raised",
];

/** An intent of any kind with no channel list of its own (the payload doesn't matter here). */
const bare = (key: string, over: Partial<NotificationIntent> = {}): NotificationIntent => {
  const [category, kind] = key.split(".") as [NotificationCategory, string];
  return {
    category,
    kind,
    recipientUserId: U1,
    dedupeKey: `bare:${key}`,
    title: "t",
    body: "b",
    createdAt: AT,
    data: {},
    ...over,
  } as unknown as NotificationIntent;
};

const sent = (
  i: NotificationIntent,
  prefs: Preference = defaultPreference(U1),
  channelAvailable: Partial<Record<NotificationChannel, boolean>> = {},
): NotificationChannel[] =>
  shouldDeliver(i, prefs, NOW, { pushPermitted: true, channelAvailable })
    .decisions.filter((d) => d.action === "send")
    .map((d) => d.channel)
    .sort();

/** Everything a person can switch off, switched off (and the child paused). */
const allMuted = (): Preference => {
  const p = defaultPreference(U1);
  for (const category of Object.keys(p.matrix) as NotificationCategory[])
    for (const channel of NOTIFICATION_CHANNELS) p.matrix[category][channel] = false;
  p.children[ATH] = { paused: true };
  return p;
};

describe("channel policy per kind", () => {
  const channelsFor = (i: NotificationIntent): NotificationChannel[] => sent(i);

  it("the cap lists only the kinds the audit added: an older kind has none", () => {
    expect(Object.keys(KIND_CHANNELS).sort()).toEqual([...ADDED_KINDS].sort());
    for (const channels of Object.values(KIND_CHANNELS)) expect(channels).toContain("in_app");
    for (const key of [
      "schedule.session_created",
      "payments.payment_received",
      "payments.dispute_opened",
      "documents.clearance_expiring",
      "staff.clearance_due",
      "account.trial_reminder",
      "marketing.promotion",
      ...SAFEGUARDING_KINDS.map((k) => `safeguarding.${k}`),
    ])
      expect(kindChannels(bare(key)), key).toBeNull();
  });

  it("new special-category kinds never email", () => {
    for (const key of DETAIL_FREE_KINDS) expect(KIND_CHANNELS[key], key).not.toContain("email");
  });

  it("every safeguarding kind reaches in-app, push and email, whatever the person muted", () => {
    for (const kind of SAFEGUARDING_KINDS) {
      const i = bare(`safeguarding.${kind}`, { athleteId: ATH });
      expect(isMandatory(i), kind).toBe(true);
      expect(sent(i), kind).toEqual(["email", "in_app", "push"]);
      const plan = shouldDeliver(i, allMuted(), NOW, { pushPermitted: true });
      expect(
        plan.decisions.filter((d) => d.action === "send").map((d) => [d.channel, d.reason]),
        kind,
      ).toEqual([
        ["in_app", "mandatory"],
        ["push", "mandatory"],
        ["email", "mandatory"],
      ]);
    }
    // The kinds the review named, spelled out so a rename can't drop one silently.
    for (const key of KIND_ONLY_EMAIL_KINDS)
      expect(sent(bare(key), allMuted()), key).toEqual(["email", "in_app", "push"]);
  });

  it("a case update follows the mandatory rule (no channel list of its own)", () => {
    const c = caseUpdatedIntents({ caseId: "case_1", version: 1, recipientUserIds: [U1], at: AT });
    expect(c[0]!.channels).toBeUndefined();
    expect(sent(c[0]!, allMuted())).toEqual(["email", "in_app", "push"]);
  });

  it("sms and whatsapp still flow for an older kind when the academy has them and the member turned them on", () => {
    const p = defaultPreference(U1);
    p.matrix.payments.sms = true;
    p.matrix.schedule.whatsapp = true;
    p.matrix.safeguarding.sms = true;
    p.matrix.safeguarding.whatsapp = true;
    const on = { sms: true, whatsapp: true };
    expect(sent(bare("payments.payment_due"), p, on)).toContain("sms");
    expect(sent(bare("payments.payment_due"), p, on)).not.toContain("whatsapp");
    expect(sent(bare("schedule.session_changed"), p, on)).toContain("whatsapp");
    // FOLLOWUP-G: an urgent kind texts only when push can't reach the person, never on WhatsApp.
    expect(sent(bare("safeguarding.emergency_alert"), p, on)).toEqual(["email", "in_app", "push"]);
    // Not set up by the academy, or not turned on by the member: nothing goes.
    expect(sent(bare("payments.payment_due"), p, { sms: false })).not.toContain("sms");
    expect(sent(bare("payments.payment_due"), defaultPreference(U1), on)).not.toContain("sms");
    // A new kind keeps its cap.
    p.matrix.schedule.sms = true;
    expect(sent(bare("schedule.booking_confirmed"), p, on)).toEqual(["in_app", "push"]);
  });

  it("older kinds keep the email and push they had", () => {
    for (const key of [
      "schedule.session_created",
      "schedule.fixture_result",
      "schedule.coach_session_reminder",
      "schedule.session_waitlist_offer",
      "schedule.fixture_moved",
      "payments.order_updated",
      "payments.return_updated",
      "payments.case_updated",
      "documents.clearance_expiring",
      "staff.clearance_due",
      "account.file_quarantined",
    ])
      expect(sent(bare(key)), key).toContain("email");
    for (const key of [
      "payments.payment_received",
      "payments.dispute_opened",
      "account.trial_reminder",
      "account.subscription_unpaid",
      "account.provider_paused",
    ])
      expect(sent(bare(key)), key).toEqual(["email", "in_app", "push"]);
  });

  it("a per-child email opt-in works for RSVP, attendance and progress", () => {
    for (const key of [
      "rsvp.rsvp_reminder",
      "rsvp.rsvp_summary",
      "attendance.marked_absent",
      "attendance.marked_late",
      "progress.assessment_published",
      "progress.report_ready",
    ]) {
      const i = bare(key, { athleteId: ATH });
      const category = i.category as "rsvp" | "attendance" | "progress";
      expect(sent(i), key).toEqual(["in_app", "push"]);
      const p = defaultPreference(U1);
      p.children[ATH] = { matrix: { [category]: { email: true } } };
      expect(sent(i, p), key).toEqual(["email", "in_app", "push"]);
    }
  });

  it("new financial and account matters email; new time-sensitive things push", () => {
    for (const k of [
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
    expect(channelsFor(booking)).toEqual(["in_app", "push"]);
    const rtp = returnToPlayIntents({
      recordId: "r",
      athleteId: ATH,
      status: "cleared",
      recipientUserIds: [U1],
      at: AT,
    })[0]!;
    expect(channelsFor(rtp)).toEqual(["in_app", "push"]);
    // Even with the email cell switched on for the child, and without the builder's own list.
    const p = defaultPreference(U1);
    p.matrix.progress.email = true;
    for (const key of DETAIL_FREE_KINDS)
      expect(sent(bare(key, { athleteId: ATH }), p), key).not.toContain("email");
  });

  it("new billing notices go in-app and by email; a dispute keeps its push", () => {
    const trial = trialEndedIntent({ recipientUserId: U1, tenantKey: "t", endedAt: AT });
    expect(channelsFor(trial)).toEqual(["email", "in_app"]);
    // Mandatory inside the cap: muting can't take the email away.
    expect(sent(trial, allMuted())).toEqual(["email", "in_app"]);
    const dispute = disputeOpenedIntents({
      disputeId: "d",
      amountMinor: 100,
      currency: "AED",
      dueBy: AT,
      recipientUserIds: [U1],
      at: AT,
    })[0]!;
    expect(channelsFor(dispute)).toEqual(["email", "in_app", "push"]);
  });

  it("mandatory kinds stay mandatory and an intent's own channels still win", () => {
    expect(isMandatory({ category: "safeguarding", kind: "pickup_notice" })).toBe(true);
    expect(isMandatory({ category: "payments", kind: "membership_suspended" })).toBe(true);
    expect(isMandatory({ category: "account", kind: "trial_ended" })).toBe(true);
    expect(isMandatory({ category: "staff", kind: "incident_reported_staff" })).toBe(true);
    const i = trialEndedIntent({ recipientUserId: U1, tenantKey: "t", endedAt: AT });
    const narrowed = { ...i, channels: ["in_app"] as NotificationChannel[] };
    expect(channelsFor(narrowed)).toEqual(["in_app"]);
  });
});

describe("staff invite expiry reminder", () => {
  it("tells the inviter once per invite, in-app, with the date and no address", () => {
    const i = inviteExpiringIntent({
      recipientUserId: U1,
      inviteId: "sinv_9",
      inviteeName: "Dana Haddad",
      role: "coach",
      expiresAt: "2026-11-13T10:00:00.000Z",
      at: AT,
    });
    expect(i.dedupeKey).toBe("invite-expiring:sinv_9");
    expect(i.recipientUserId).toBe(U1);
    expect(i.body).toContain("2026-11-13");
    expect(i.body.length).toBeLessThanOrEqual(90);
    expect(JSON.stringify(i)).not.toMatch(/@/);
    expect(kindChannels(i)).toEqual(["in_app"]);
  });
});

describe("availability status words (NL8, special category)", () => {
  it("every word reads the same: no diagnosis, label, restriction or name, in-app + push only", () => {
    const out = INJURY_STATUS_WORDS.flatMap((status) =>
      injuryStatusIntents({
        recordId: "inj_1",
        athleteId: ATH,
        status,
        recipientUserIds: [U1, U1, U2],
        at: AT,
      }),
    );
    expect(out).toHaveLength(INJURY_STATUS_WORDS.length * 2);
    for (const i of out) {
      expect(i.title).toBe("Availability update");
      expect(i.body).toBe("An athlete's availability status changed. Open the app for the status.");
      expect(Object.keys(i.data).sort()).toEqual(["athleteId", "status"]);
      expect(kindChannels(i)).toEqual(["in_app", "push"]);
      expect(DETAIL_FREE_KINDS).toContain(kindKeyOf(i));
    }
    expect(new Set(out.map((i) => i.dedupeKey)).size).toBe(out.length);
  });
});

describe("shop order and return notices (NL6)", () => {
  it("only staff-moved statuses a family acts on; payment and refund statuses have their own", () => {
    expect([...ORDER_NOTICE_STATUSES]).toEqual(["fulfilled", "completed", "cancelled"]);
    expect([...RETURN_NOTICE_STATUSES]).toEqual(["approved", "rejected", "received", "exchanged"]);
    for (const s of ["pending_payment", "paid", "refunded"] as const) {
      expect(ORDER_NOTICE_STATUSES as readonly string[]).not.toContain(s);
      expect(RETURN_NOTICE_STATUSES as readonly string[]).not.toContain(s);
    }
  });
});

describe("the no-safeguarding-lead notice (owner review 2026-11-15, B1)", () => {
  const intents = noSafeguardingLeadIntents({
    recipientUserIds: [U1, "usr_other", U1],
    cases: 2,
    day: "2026-11-11",
    at: AT,
  });

  it("is one notice per owner or admin, with the fixed wording and no child, case or text", () => {
    expect(intents.map((i) => i.recipientUserId).sort()).toEqual([U1, "usr_other"].sort());
    for (const i of intents) {
      expect(i.title).toBe(NO_LEAD_TITLE);
      expect(i.title).toBe("A safeguarding case has no lead who covers it");
      expect(i.body).toBe("A safeguarding case has no lead who covers it. Name a lead now.");
      expect(i.athleteId).toBeNull();
      expect(i.data).toEqual({ cases: 2, day: "2026-11-11" });
      expect(JSON.stringify([i.title, i.body, i.data])).not.toMatch(/caseId|athlete|summary/i);
    }
    expect(NO_LEAD_BODY).toBe(intents[0]!.body);
  });

  it("repeats daily: the dedupe key carries the day", () => {
    const next = noSafeguardingLeadIntents({
      recipientUserIds: [U1],
      cases: 2,
      day: "2026-11-12",
      at: AT,
    });
    expect(next[0]!.dedupeKey).not.toBe(intents.find((i) => i.recipientUserId === U1)!.dedupeKey);
  });

  it("goes in-app and email only, never a push, whatever the person muted", () => {
    const i = intents[0]!;
    expect(isMandatory(i)).toBe(true);
    expect(kindChannels(i)).toEqual(["in_app", "email"]);
    expect(sent(i, allMuted())).toEqual(["email", "in_app"]);
    expect(textRule(i, "sms")).toBe("never");
    expect(textRule(i, "whatsapp")).toBe("never");
  });
});

describe("account.email_unlock (ACA-2901 f4)", () => {
  const TOKEN = `wm1.${"a".repeat(96)}.${"b".repeat(43)}`;
  const notice = (link: string) => ({
    category: "account" as const,
    kind: "email_unlock",
    data: { at: AT, surface: "idle_lock", link },
  });

  it("reaches the inbox only (identity mails it), whatever the member muted, never by text", () => {
    const i = bare("account.email_unlock");
    expect(isMandatory(i)).toBe(true);
    expect(sent(i)).toEqual(["in_app"]);
    expect(sent(i, allMuted())).toEqual(["in_app"]);
    expect(textRule(i, "sms")).toBe("never");
    expect(textRule(i, "whatsapp")).toBe("never");
  });

  it("opens its own This wasn't me page with the token in the fragment (ACA-2952)", () => {
    const link = `/security/wasnt-me#token=${TOKEN}`;
    const opened = deepLinkFor(notice(link))?.console;
    expect(opened).toBe(link);
    const url = new URL(opened ?? "", "https://console.academorix.com");
    expect(url.pathname).toBe("/security/wasnt-me");
    expect(url.search).toBe("");
    expect(new URLSearchParams(url.hash.slice(1)).get("token")).toBe(TOKEN);
  });

  it("still opens a notice stored before the move (legacy ?token=)", () => {
    const link = `/security/wasnt-me?token=${TOKEN}`;
    expect(deepLinkFor(notice(link))?.console).toBe(link);
  });

  it("opens nothing else", () => {
    for (const other of [
      "https://evil.example/x",
      "//evil.example",
      "/settings?token=x",
      "/settings#token=x",
      "/security/wasnt-me",
      "/security/wasnt-me#token=",
      "/security/wasnt-me#token=x&next=//evil.example",
      "/security/wasnt-me#other=x",
      "",
    ])
      expect(deepLinkFor(notice(other))?.console, other).toBe("/me/security");
  });
});
