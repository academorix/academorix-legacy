/**
 * @file gap-intents.ts
 * @description Purpose: Pure notification intent builders for the events the gaps audit found telling nobody, plus later additions (ACA-2881 safeguarding lead requests; ACA-2885 their expiry and the 90-day owner confirmation).
 * Boundary: builds intents only (copy, recipients passed in, dedupe keys); never sends, never reads data.
 * Runtime: any (services and tests).
 * Governing contract: notification gaps audit 2026-11-11; AGENTS.md PII table (no child or case data in notices).
 */
import type { Iso } from "../ids";
import { formatMoney } from "../billing/billing";
import { notificationIntent, type NotificationIntent } from "../comms/notifications";

/*
 * Intents for the events that used to tell nobody, second pass (notification gaps audit,
 * 2026-11-11: every "Should" and "Later" row). Pure: producers and the notifications service call
 * them, so the copy and the privacy rules are tested in one place.
 *
 * Rules every builder keeps:
 *   - a body is at most 90 characters (a locked screen shows it);
 *   - safeguarding, medical, return-to-play, injury, clearance and document notices carry a status
 *     word at most: no child name, no detail, no label, no file name;
 *   - recipients are passed in already resolved server-side, inside the tenant;
 *   - the dedupe key is built on the record, so a redelivered event notifies once.
 */

const clip = (s: string, n = 90) => (s.length <= n ? s : `${s.slice(0, n - 1)}…`);
const when = (iso: string) => iso.slice(0, 16).replace("T", " ");
const unique = (ids: readonly string[]) => [...new Set(ids.filter(Boolean))];

// ───────────────────────────── account and billing (owners, billing managers) ─────────────────────────────

/** The trial ended without a plan: the academy is read-only until one is chosen. */
export function trialEndedIntent(input: {
  recipientUserId: string;
  tenantKey: string;
  endedAt: Iso;
}): NotificationIntent {
  return notificationIntent("account", "trial_ended", {
    recipientUserId: input.recipientUserId,
    dedupeKey: `trial-ended:${input.tenantKey}`,
    createdAt: input.endedAt,
    title: "Your free trial has ended",
    body: "Your academy is read-only until you choose a plan. Nothing is deleted.",
    data: { endedAt: input.endedAt },
  });
}

/** The first failed Academorix subscription payment (the unpaid clock starts here). */
export function subscriptionPaymentFailedIntent(input: {
  recipientUserId: string;
  /** One notice per unpaid spell: the time the unpaid clock started. */
  unpaidSince: Iso;
}): NotificationIntent {
  return notificationIntent("account", "subscription_payment_failed", {
    recipientUserId: input.recipientUserId,
    dedupeKey: `subscription-payment-failed:${input.unpaidSince}`,
    createdAt: input.unpaidSince,
    title: "Your Academorix payment failed",
    body: "We'll try the card again. Update your payment method to avoid a read-only academy.",
    data: { failedAt: input.unpaidSince },
  });
}

/** An Academorix operator changed the academy's account. Owners are told what and when. */
export function operatorActionIntent(input: {
  recipientUserId: string;
  /** `<action>:<operator-log id or key>`: one notice per action. */
  dedupeKey: string;
  action:
    | "trial_extended"
    | "plan_changed"
    | "credit_applied"
    | "went_live"
    | "requirement_approved"
    | "requirement_changes"
    | "founding_first_charge";
  /** The requirement key for `requirement_*` (a system word such as `trade_licence`). */
  requirement?: string;
  plan?: string;
  trialEndsAt?: Iso;
  amountMinor?: number;
  currency?: string;
  at: Iso;
}): NotificationIntent {
  // The item's name in a sentence: `trade_licence` → "trade licence". Never the reviewer's reason (free text).
  const item = (input.requirement ?? "requirement").replace(/_/g, " ");
  const copy = {
    trial_extended: {
      title: "Your free trial was extended",
      body: input.trialEndsAt
        ? `Your trial now ends on ${input.trialEndsAt.slice(0, 10)}.`
        : "Your trial was extended by Academorix support.",
    },
    plan_changed: {
      title: "Your plan was changed",
      body: input.plan
        ? `Academorix support moved your academy to the ${input.plan} plan.`
        : "Academorix support changed your plan.",
    },
    credit_applied: {
      title: "A credit was added to your account",
      body:
        input.amountMinor && input.currency
          ? `${formatMoney({ amountMinor: input.amountMinor, currency: input.currency })} will come off your next Academorix invoice.`
          : "A credit will come off your next Academorix invoice.",
    },
    went_live: {
      title: "Your academy is live",
      body: "Families now receive your notifications by push and email.",
    },
    requirement_approved: {
      title: "A requirement was approved",
      body: clip(`Academorix approved your ${item}.`),
    },
    requirement_changes: {
      title: "A requirement needs your attention",
      body: clip(`Academorix needs changes to your ${item}. Open Requirements to see what to do.`),
    },
    // ACA-2135: a founding academy's free months end; `trialEndsAt` is that day (the first charge
    // when a card is on file). It asks for a card: without one nothing is charged and the academy
    // turns read-only on that day until a plan is paid.
    founding_first_charge: {
      title: "Add a card before your founding free months end",
      body: input.trialEndsAt
        ? `Your free months end on ${input.trialEndsAt.slice(0, 10)}. To keep your plan, add a card in billing before then: the first charge at its list price${
            input.amountMinor && input.currency
              ? ` (${formatMoney({ amountMinor: input.amountMinor, currency: input.currency })})`
              : ""
          } is taken that day. Nothing is charged before it, and without a card nothing is charged at all: the academy turns read-only until you choose a plan.`
        : "Your founding free months end soon. Add a card in billing to keep your plan; without one nothing is charged and the academy turns read-only.",
    },
  }[input.action];
  return notificationIntent("account", "operator_action", {
    recipientUserId: input.recipientUserId,
    dedupeKey: `operator-action:${input.dedupeKey}`,
    createdAt: input.at,
    ...copy,
    data: {
      action: input.action,
      ...(input.requirement ? { requirement: input.requirement } : {}),
      ...(input.plan ? { plan: input.plan } : {}),
      ...(input.trialEndsAt ? { trialEndsAt: input.trialEndsAt } : {}),
      ...(input.amountMinor ? { amountMinor: input.amountMinor } : {}),
      ...(input.currency ? { currency: input.currency } : {}),
    },
  });
}

/** The academy's closure started (30 days' grace, read-only) or was cancelled. */
export function closureIntent(input: {
  recipientUserId: string;
  /** The event's own dedupe key (`erasure:<tenant>:<closingAt>:<kind>`). */
  dedupeKey: string;
  change: "started" | "cancelled";
  eraseAfter?: Iso | null;
  at: Iso;
}): NotificationIntent {
  return notificationIntent("account", "closure_update", {
    recipientUserId: input.recipientUserId,
    dedupeKey: input.dedupeKey,
    createdAt: input.at,
    title: input.change === "started" ? "Academy closure started" : "Academy closure cancelled",
    body:
      input.change === "started"
        ? `Read-only now${input.eraseAfter ? `; data is erased after ${input.eraseAfter.slice(0, 10)}` : ""}. You can cancel until then.`
        : "Your academy is back to normal. Nothing was erased.",
    data: {
      change: input.change,
      ...(input.change === "started" && input.eraseAfter ? { eraseAfter: input.eraseAfter } : {}),
    },
  });
}

// ───────────────────────────── staff and access ─────────────────────────────

/** A role was granted, changed (expiry, conditions) or revoked: the staff member is told. */
export function roleChangedIntent(input: {
  recipientUserId: string;
  /** `grant.<kind>:<grantId>` plus the change time for an edit. */
  dedupeKey: string;
  change: "granted" | "changed" | "revoked";
  role: string;
  at: Iso;
}): NotificationIntent {
  const role = input.role.replace(/_/g, " ");
  return notificationIntent("account", "role_changed", {
    recipientUserId: input.recipientUserId,
    dedupeKey: `role-changed:${input.dedupeKey}`,
    createdAt: input.at,
    title:
      input.change === "granted"
        ? "You were given access"
        : input.change === "revoked"
          ? "Your access was removed"
          : "Your access was changed",
    body: clip(
      input.change === "granted"
        ? `You now have the ${role} role.`
        : input.change === "revoked"
          ? `You no longer have the ${role} role.`
          : `Your ${role} role was updated.`,
    ),
    data: { change: input.change, role: input.role },
  });
}

/** A staff invite was accepted: the person who invited hears it (in-app). */
export function inviteAcceptedIntent(input: {
  recipientUserId: string;
  inviteId: string;
  inviteeName: string;
  role: string;
  at: Iso;
}): NotificationIntent {
  return notificationIntent("account", "invite_accepted", {
    recipientUserId: input.recipientUserId,
    dedupeKey: `invite-accepted:${input.inviteId}`,
    createdAt: input.at,
    title: "Your invite was accepted",
    body: clip(
      `${input.inviteeName.trim() || "Your invitee"} joined as ${input.role.replace(/_/g, " ")}.`,
    ),
    data: { role: input.role },
  });
}

/**
 * A staff invite will expire soon and nobody accepted it: the person who invited hears it once
 * (in-app), so they can send a new one. The invitee's own email is sent by iam (event notice).
 */
export function inviteExpiringIntent(input: {
  recipientUserId: string;
  inviteId: string;
  inviteeName: string;
  role: string;
  expiresAt: Iso;
  at: Iso;
}): NotificationIntent {
  return notificationIntent("account", "invite_expiring", {
    recipientUserId: input.recipientUserId,
    dedupeKey: `invite-expiring:${input.inviteId}`,
    createdAt: input.at,
    title: "An invite is about to expire",
    body: clip(
      `${input.inviteeName.trim() || "Your invitee"} hasn't joined yet. The invite ends ${input.expiresAt.slice(0, 10)}.`,
    ),
    data: { role: input.role, expiresAt: input.expiresAt },
  });
}

/** The requester hears the outcome of an approval request (in-app + push). */
export function approvalDecidedIntent(input: {
  recipientUserId: string;
  approvalId: string;
  outcome: "approved" | "declined";
  at: Iso;
}): NotificationIntent {
  return notificationIntent("staff", "approval_decided", {
    recipientUserId: input.recipientUserId,
    dedupeKey: `approval-decided:${input.approvalId}`,
    createdAt: input.at,
    title: input.outcome === "approved" ? "Request approved" : "Request declined",
    body: "Open the app to see the decision.",
    data: { approvalId: input.approvalId, outcome: input.outcome },
  });
}

// ───────────────────────────── families and scheduling ─────────────────────────────

const PRIVATE_COPY = {
  requested: {
    coach: ["Private session requested", "A family asked for a private session with you."],
    guardian: ["Private session requested", "We've passed your request to the academy."],
  },
  proposed: {
    coach: ["Private session proposed", "A time was proposed to the family."],
    guardian: ["A time was proposed", "Open the app to accept the proposed private session."],
  },
  accepted: {
    coach: ["Private session booked", "A private session with you is now booked."],
    guardian: ["Private session booked", "Your private session is confirmed."],
  },
  cancelled: {
    coach: ["Private session cancelled", "A private session with you was cancelled."],
    guardian: ["Private session cancelled", "A private session was cancelled."],
  },
  no_show: {
    coach: ["Marked no-show", "A private session was marked as a no-show."],
    guardian: ["Marked no-show", "A private session was marked as a no-show."],
  },
} as const;

/** One intent per recipient of a private-session change; the actor is left out by the caller. */
export function privateSessionIntents(input: {
  bookingId: string;
  /** The change's own dedupe key (`private-booking.<kind>:<bookingId>`). */
  dedupeKey: string;
  change: "requested" | "proposed" | "accepted" | "cancelled" | "no_show";
  startsAt: Iso;
  guardianUserIds: readonly string[];
  coachUserIds: readonly string[];
  at: Iso;
}): NotificationIntent[] {
  const one = (audience: "guardian" | "coach", recipientUserId: string) => {
    const [title, body] = PRIVATE_COPY[input.change][audience];
    return notificationIntent("schedule", "private_session_update", {
      recipientUserId,
      dedupeKey: `${input.dedupeKey}:${audience}:${recipientUserId}`,
      createdAt: input.at,
      channels: ["in_app", "push"],
      title,
      body: clip(`${body} ${when(input.startsAt)}`),
      data: {
        bookingId: input.bookingId,
        change: input.change,
        startsAt: input.startsAt,
        audience,
      },
    });
  };
  // A person who is both coach and guardian gets the guardian copy once.
  const guardians = unique(input.guardianUserIds);
  const coaches = unique(input.coachUserIds).filter((u) => !guardians.includes(u));
  return [...guardians.map((u) => one("guardian", u)), ...coaches.map((u) => one("coach", u))];
}

/** A seat on a bookable session was taken or given back: the athlete's guardians are told. */
export function bookingIntents(input: {
  kind: "confirmed" | "cancelled";
  bookingId: string;
  /** The booking event's own dedupe key. */
  dedupeKey: string;
  eventId: string;
  title: string;
  startsAt: Iso;
  athleteId: string;
  guardianUserIds: readonly string[];
  at: Iso;
}): NotificationIntent[] {
  const data = {
    bookingId: input.bookingId,
    eventId: input.eventId,
    startsAt: input.startsAt,
    title: input.title,
  };
  return unique(input.guardianUserIds).map((recipientUserId) => {
    const base = {
      recipientUserId,
      athleteId: input.athleteId,
      dedupeKey: `${input.dedupeKey}:${recipientUserId}`,
      createdAt: input.at,
      channels: ["in_app", "push"] as ("in_app" | "push")[],
      data,
    };
    return input.kind === "confirmed"
      ? notificationIntent("schedule", "booking_confirmed", {
          ...base,
          title: "Booking confirmed",
          body: clip(`${input.title} · ${when(input.startsAt)}`),
        })
      : notificationIntent("schedule", "booking_cancelled", {
          ...base,
          title: "Booking cancelled",
          body: clip(`${input.title} · ${when(input.startsAt)}`),
        });
  });
}

/** An assessment was saved: the guardians and the adult athlete (in-app + push, no scores). */
export function assessmentPublishedIntents(input: {
  assessmentId: string;
  athleteId: string;
  recipientUserIds: readonly string[];
  at: Iso;
}): NotificationIntent[] {
  return unique(input.recipientUserIds).map((recipientUserId) =>
    notificationIntent("progress", "assessment_published", {
      recipientUserId,
      athleteId: input.athleteId,
      dedupeKey: `assessment-published:${input.assessmentId}:${recipientUserId}`,
      createdAt: input.at,
      title: "New assessment",
      body: "A coach published a new assessment. Open the app to read it.",
      data: { assessmentId: input.assessmentId, athleteId: input.athleteId },
    }),
  );
}

// ───────────────────────────── money ─────────────────────────────

/** A card dispute (chargeback) was opened: finance staff, with the reply deadline. */
export function disputeOpenedIntents(input: {
  disputeId: string;
  amountMinor: number;
  currency: string;
  dueBy: Iso;
  recipientUserIds: readonly string[];
  at: Iso;
}): NotificationIntent[] {
  return unique(input.recipientUserIds).map((recipientUserId) =>
    notificationIntent("payments", "dispute_opened", {
      recipientUserId,
      dedupeKey: `dispute-opened:${input.disputeId}:${recipientUserId}`,
      createdAt: input.at,
      title: "A payment was disputed",
      body: clip(
        `${formatMoney({ amountMinor: input.amountMinor, currency: input.currency })} disputed. Reply by ${input.dueBy.slice(0, 10)}.`,
      ),
      data: {
        disputeId: input.disputeId,
        amountMinor: input.amountMinor,
        currency: input.currency,
        dueBy: input.dueBy,
      },
    }),
  );
}

/** Staff voided an invoice: the payer is told nothing is owed on it any more. */
export function invoiceVoidedIntent(input: {
  recipientUserId: string;
  invoiceId: string;
  athleteId?: string | null;
  at: Iso;
}): NotificationIntent {
  return notificationIntent("payments", "invoice_voided", {
    recipientUserId: input.recipientUserId,
    athleteId: input.athleteId ?? null,
    dedupeKey: `invoice-voided:${input.invoiceId}`,
    createdAt: input.at,
    title: "An invoice was cancelled",
    body: "Nothing is owed on it any more. Open the app to see your invoices.",
    data: { invoiceId: input.invoiceId },
  });
}

export function planCancelledIntent(input: {
  recipientUserId: string;
  planId: string;
  at: Iso;
}): NotificationIntent {
  return notificationIntent("payments", "plan_cancelled", {
    recipientUserId: input.recipientUserId,
    dedupeKey: `plan-cancelled:${input.planId}`,
    createdAt: input.at,
    title: "Your payment plan was cancelled",
    body: "The remaining instalments won't be collected. Contact the academy with questions.",
    data: { planId: input.planId },
  });
}

export function membershipPausedIntent(input: {
  recipientUserId: string;
  membershipId: string;
  athleteId?: string | null;
  from: string;
  until: string;
  at: Iso;
}): NotificationIntent {
  return notificationIntent("payments", "membership_paused", {
    recipientUserId: input.recipientUserId,
    athleteId: input.athleteId ?? null,
    dedupeKey: `membership-paused:${input.membershipId}:${input.from}:${input.until}`,
    createdAt: input.at,
    title: "A membership was paused",
    body: clip(
      `Paused from ${input.from} to ${input.until}. Your next bill moves out by the same days.`,
    ),
    data: { membershipId: input.membershipId, from: input.from, until: input.until },
  });
}

/**
 * Shop order statuses a family hears about when staff move an order (NL6; payment and refund
 * notices are separate). Built with `orderUpdatedIntent` (commerce/notifications.ts).
 */
export const ORDER_NOTICE_STATUSES = ["fulfilled", "completed", "cancelled"] as const;
export type OrderNoticeStatus = (typeof ORDER_NOTICE_STATUSES)[number];

/** Return statuses a family hears about (NL6; a refund is told by its own refund notice). */
export const RETURN_NOTICE_STATUSES = ["approved", "rejected", "received", "exchanged"] as const;
export type ReturnNoticeStatus = (typeof RETURN_NOTICE_STATUSES)[number];

/** An expense was decided (approved or rejected) or paid: the person who claimed it. */
export function expenseIntent(input: {
  recipientUserId: string;
  expenseId: string;
  change: "approved" | "rejected" | "paid";
  at: Iso;
}): NotificationIntent {
  return input.change === "paid"
    ? notificationIntent("staff", "expense_paid", {
        recipientUserId: input.recipientUserId,
        dedupeKey: `expense-paid:${input.expenseId}`,
        createdAt: input.at,
        title: "Expense paid",
        body: "Your expense claim was paid.",
        data: { expenseId: input.expenseId },
      })
    : notificationIntent("staff", "expense_decided", {
        recipientUserId: input.recipientUserId,
        dedupeKey: `expense-decided:${input.expenseId}`,
        createdAt: input.at,
        title: input.change === "approved" ? "Expense approved" : "Expense rejected",
        body: "Open the app to see the decision.",
        data: { expenseId: input.expenseId, outcome: input.change },
      });
}

// ───────────────────────────── care and coaching (status words only) ─────────────────────────────

/**
 * A return-to-play step or clearance was recorded: guardians and the coach hear a status word. The
 * copy names no child and no restriction, diagnosis or note: it says only that there is an update.
 */
export function returnToPlayIntents(input: {
  /** The step or clearance record id. */
  recordId: string;
  athleteId: string;
  status: "step" | "cleared";
  recipientUserIds: readonly string[];
  at: Iso;
}): NotificationIntent[] {
  return unique(input.recipientUserIds).map((recipientUserId) =>
    notificationIntent("progress", "return_to_play_update", {
      recipientUserId,
      athleteId: input.athleteId,
      dedupeKey: `rtp:${input.status}:${input.recordId}:${recipientUserId}`,
      createdAt: input.at,
      channels: ["in_app", "push"],
      title: "Return-to-play update",
      body:
        input.status === "cleared"
          ? "An athlete was cleared to play. Open the app for the status."
          : "A return-to-play step was recorded. Open the app for the status.",
      data: { athleteId: input.athleteId, status: input.status },
    }),
  );
}

/**
 * The status words an availability notice may carry (the "Clearances + injuries" PII row): what a
 * coach or the family may see, never a diagnosis, an injury label, a restriction or a reference.
 */
export const INJURY_STATUS_WORDS = ["injured", "available", "cleared", "clearance_valid"] as const;
export type InjuryStatusWord = (typeof INJURY_STATUS_WORDS)[number];

/** An injury or clearance status word changed: the word only. */
export function injuryStatusIntents(input: {
  recordId: string;
  athleteId: string;
  status: InjuryStatusWord;
  recipientUserIds: readonly string[];
  at: Iso;
}): NotificationIntent[] {
  return unique(input.recipientUserIds).map((recipientUserId) =>
    notificationIntent("progress", "injury_status", {
      recipientUserId,
      athleteId: input.athleteId,
      dedupeKey: `injury-status:${input.status}:${input.recordId}:${recipientUserId}`,
      createdAt: input.at,
      channels: ["in_app", "push"],
      title: "Availability update",
      body: "An athlete's availability status changed. Open the app for the status.",
      data: { athleteId: input.athleteId, status: input.status },
    }),
  );
}

/**
 * A document was signed or uploaded: the status word only, never the label or file name. The
 * document's type key (`passport`, `medical_form` …) may ride along in the data for the app to
 * word; anything that isn't a plain key (a typed label) is dropped.
 */
export function documentUpdateIntents(input: {
  documentId: string;
  athleteId: string;
  change: "signed" | "uploaded";
  documentType?: string | null;
  recipientUserIds: readonly string[];
  at: Iso;
}): NotificationIntent[] {
  const documentType =
    input.documentType && /^[a-z][a-z0-9_]{0,39}$/.test(input.documentType)
      ? input.documentType
      : null;
  return unique(input.recipientUserIds).map((recipientUserId) =>
    notificationIntent("documents", "document_update", {
      recipientUserId,
      athleteId: input.athleteId,
      dedupeKey: `document-${input.change}:${input.documentId}:${recipientUserId}`,
      createdAt: input.at,
      channels: ["in_app", "push"],
      title: input.change === "signed" ? "Document signed" : "Document uploaded",
      body:
        input.change === "signed"
          ? "A document was signed. Open the app to see it."
          : "A document was uploaded. Open the app to see it.",
      data: {
        documentId: input.documentId,
        athleteId: input.athleteId,
        change: input.change,
        ...(documentType ? { documentType } : {}),
      },
    }),
  );
}

/** A safeguarding case was updated: staff who hold it hear that there is an update, nothing else. */
export function caseUpdatedIntents(input: {
  caseId: string;
  /** Distinguishes one update from the next (the case's version). */
  version: string | number;
  recipientUserIds: readonly string[];
  at: Iso;
}): NotificationIntent[] {
  return unique(input.recipientUserIds).map((recipientUserId) =>
    notificationIntent("safeguarding", "concern_update", {
      recipientUserId,
      // No athlete: a case notice never ties a child to the push.
      dedupeKey: `case-updated:${input.caseId}:${input.version}:${recipientUserId}`,
      createdAt: input.at,
      // No channel list: safeguarding is mandatory (in-app + push + email), and the email is the
      // kind-only staff notice, never this title or body.
      title: "A case was updated",
      body: "Open the console to read the update.",
      data: { concernId: input.caseId, athleteId: "" },
    }),
  );
}

// ───────────────────────────── later ─────────────────────────────

/** Someone was added to or removed from the organization: the member, in-app + email. */
export function organizationMemberIntent(input: {
  recipientUserId: string;
  memberId: string;
  change: "added" | "removed";
  role?: string;
  at: Iso;
}): NotificationIntent {
  return notificationIntent("account", "organization_member_changed", {
    recipientUserId: input.recipientUserId,
    dedupeKey: `organization-member:${input.change}:${input.memberId}:${input.at}`,
    createdAt: input.at,
    title:
      input.change === "added"
        ? "You were added to an organization"
        : "You were removed from an organization",
    body:
      input.change === "added"
        ? "You can now see its academies. Open the console to get started."
        : "You no longer see that organization's academies.",
    data: { change: input.change, ...(input.role ? { role: input.role } : {}) },
  });
}

/**
 * ACA-2774: an ownership offer moved: offered (to the person offered it), declined (to the owner who
 * offered it), cancelled (to the person it was offered to). In-app + email, words only: never a
 * name, an academy's or organization's name, or what the person holds afterwards.
 */
export function ownershipTransferIntent(input: {
  recipientUserId: string;
  /** otr_… */
  transferId: string;
  stage: "offered" | "declined" | "cancelled";
  of: "academy" | "organization";
  at: Iso;
}): NotificationIntent {
  const what = input.of === "academy" ? "an academy" : "an organization";
  const title =
    input.stage === "offered"
      ? `You were offered ownership of ${what}`
      : input.stage === "declined"
        ? "Your ownership offer was declined"
        : "An ownership offer to you was withdrawn";
  const body =
    input.stage === "offered"
      ? "Open the console to accept or decline. The offer lapses after 7 days."
      : input.stage === "declined"
        ? "Nothing changed: you are still the owner."
        : "Nothing changed: the owner withdrew the offer.";
  return notificationIntent("account", "ownership_transfer", {
    recipientUserId: input.recipientUserId,
    dedupeKey: `ownership-transfer:${input.stage}:${input.transferId}`,
    createdAt: input.at,
    title,
    body: clip(body),
    data: { stage: input.stage, of: input.of },
  });
}

/**
 * An organization owner signed in with the break-glass passkey while the organization requires its
 * single sign-on (CTO ruling, 28 Nov 2026): each of its other owners and admins, in-app (mandatory,
 * account security). Ids only: never the owner's name, an address, a device or a place.
 */
export function organizationBreakGlassIntent(input: {
  recipientUserId: string;
  /** acc_… */
  accountId: string;
  /** usr_… of the owner who signed in. */
  actorUserId: string;
  at: Iso;
}): NotificationIntent {
  return notificationIntent("account", "organization_break_glass", {
    recipientUserId: input.recipientUserId,
    dedupeKey: `organization-break-glass:${input.accountId}:${input.actorUserId}:${input.at}`,
    createdAt: input.at,
    title: "Break-glass sign-in to your organization",
    body: "An owner signed in with the break-glass passkey. Check it was expected.",
    data: { via: "passkey" },
  });
}

/**
 * A verified single sign-on domain of the organization lapsed, and dropping it would lock out
 * `people` of its owners and admins (auth realm r3): it stays verified with a warning until someone
 * acts. Each of the organization's owners and admins, in-app (mandatory, account security). The
 * domain and the count only, never who. One notice per domain and day.
 */
export function organizationDomainLapsedIntent(input: {
  recipientUserId: string;
  /** acc_… */
  accountId: string;
  domain: string;
  people: number;
  at: Iso;
}): NotificationIntent {
  return notificationIntent("account", "organization_domain_lapsed", {
    recipientUserId: input.recipientUserId,
    dedupeKey: `organization-domain-lapsed:${input.accountId}:${input.domain}:${input.at.slice(0, 10)}`,
    createdAt: input.at,
    title: "A sign-in domain needs your attention",
    body: "Its DNS record is gone. It stays verified so no owner is locked out: fix it now.",
    data: { domain: input.domain, people: input.people },
  });
}

/** The words for a requirement kind in a notice (ACA-2444); an unknown kind reads "document". */
const REQUIREMENT_KIND_WORDS: Readonly<Record<string, string>> = {
  trade_licence: "trade licence",
  proof_of_address: "proof of address",
  background_check: "background check",
  sms_sender_letter: "sender name letter",
};

/**
 * Academorix asked the academy for a document (ACA-2444): one notice per owner / admin, in-app and
 * email. The kind only: never a value, a document or the reviewer's reason (free text that could
 * carry personal data stays in the audit log).
 */
export function requirementRequestedIntents(input: {
  requirementId: string;
  kind: string;
  recipientUserIds: readonly string[];
  at: Iso;
}): NotificationIntent[] {
  const what = REQUIREMENT_KIND_WORDS[input.kind] ?? "document";
  return [...new Set(input.recipientUserIds)].map((recipientUserId) =>
    notificationIntent("account", "requirement_requested", {
      recipientUserId,
      dedupeKey: `requirement-requested:${input.requirementId}:${recipientUserId}`,
      createdAt: input.at,
      title: `Document needed: ${what}`,
      body: "Academorix asked your academy for a document. Open Settings, then Requirements, to send it.",
      data: { requirementId: input.requirementId, kind: input.kind },
    }),
  );
}

/** What happened to an offer to be the safeguarding lead (ACA-2881). */
export type SafeguardingLeadChange = "offered" | "accepted" | "declined" | "cancelled";

/** The seat an offer is for (ACA-2886): the safeguarding lead, or the deputy who covers. */
export type SafeguardingLeadPosition = "lead" | "deputy";

/** The role's words for a position: "safeguarding lead" or "deputy safeguarding lead". */
const roleWords = (p: SafeguardingLeadPosition | undefined): string =>
  p === "deputy" ? "deputy safeguarding lead" : "safeguarding lead";

/**
 * Naming the safeguarding lead (ACA-2881) or the deputy (ACA-2886): one in-app notice per owner and
 * admin for every change of an offer, and the offer itself (and its cancellation) to the person
 * asked, which opens their own accept / decline page. Fixed wording: staff names may appear, never
 * a case, a child, a concern or anything a safeguarding lead reads. Deduped per offer, change and
 * recipient, so a redelivered call notifies once.
 */
export function safeguardingLeadNominationIntents(input: {
  nominationId: string;
  change: SafeguardingLeadChange;
  /** lead (the default) or deputy. */
  position?: SafeguardingLeadPosition;
  /** The person asked to be the lead. */
  nomineeUserId: string;
  nomineeName: string;
  /** Every owner and admin of the academy (resolved server-side, inside the tenant). */
  adminUserIds: readonly string[];
  at: Iso;
}): NotificationIntent[] {
  const who = input.nomineeName.trim() || "A staff member";
  const role = roleWords(input.position);
  const Role = role.charAt(0).toUpperCase() + role.slice(1);
  const position = input.position ?? "lead";
  const adminTitle: Record<SafeguardingLeadChange, string> = {
    offered: `${Role} asked`,
    accepted: `${Role} named`,
    declined: `${Role} declined`,
    cancelled: `${Role} request cancelled`,
  };
  const adminBody: Record<SafeguardingLeadChange, string> = {
    offered: `${who} was asked to be the ${role}. It waits for them to accept.`,
    accepted: `${who} accepted and is now ${position === "deputy" ? "the deputy safeguarding lead" : "a safeguarding lead"}.`,
    declined: `${who} declined to be the ${role}. You can ask someone else.`,
    cancelled: `The request for ${who} to be the ${role} was cancelled.`,
  };
  const out = unique(input.adminUserIds)
    .filter((id) => id !== input.nomineeUserId)
    .map((recipientUserId) =>
      notificationIntent("account", "safeguarding_lead_nomination", {
        recipientUserId,
        dedupeKey: `dsl-nomination:${input.change}:${input.nominationId}:${recipientUserId}`,
        createdAt: input.at,
        title: adminTitle[input.change],
        body: clip(adminBody[input.change]),
        data: {
          change: input.change,
          nominationId: input.nominationId,
          position,
          forNominee: false,
        },
      }),
    );
  if (input.change === "offered" || input.change === "cancelled")
    out.push(
      notificationIntent("account", "safeguarding_lead_nomination", {
        recipientUserId: input.nomineeUserId,
        dedupeKey: `dsl-nomination:${input.change}:${input.nominationId}:${input.nomineeUserId}`,
        createdAt: input.at,
        title:
          input.change === "offered"
            ? `You were asked to be the ${role}`
            : `The ${role} request was cancelled`,
        body: clip(
          input.change === "offered"
            ? "Open it to read what the role means, then accept or decline."
            : `You were not made the ${role}. Nothing changed for you.`,
        ),
        data: {
          change: input.change,
          nominationId: input.nominationId,
          position,
          forNominee: true,
        },
      }),
    );
  return out;
}

/**
 * "Change" on a finished row (ACA-2886): the person who held the lead (or deputy) position is told
 * once that someone else accepted it and their safeguarding access ended. The new holder's name and
 * a status word only, never a case or a child; deduped per request.
 */
export function safeguardingLeadReplacedIntents(input: {
  nominationId: string;
  position: SafeguardingLeadPosition;
  /** Who held the position until now. */
  replacedUserId: string;
  newHolderName: string;
  at: Iso;
}): NotificationIntent[] {
  const who = input.newHolderName.trim() || "Another staff member";
  const role = roleWords(input.position);
  return [
    notificationIntent("account", "safeguarding_lead_nomination", {
      recipientUserId: input.replacedUserId,
      dedupeKey: `dsl-nomination:replaced:${input.nominationId}:${input.replacedUserId}`,
      createdAt: input.at,
      title: `You are no longer the ${role}`,
      body: clip(`${who} accepted the role. Your safeguarding access from it has ended.`),
      data: {
        change: "replaced",
        nominationId: input.nominationId,
        position: input.position,
        forNominee: false,
      },
    }),
  ];
}

/**
 * A request to be the safeguarding lead ran out after 7 days with no answer (ACA-2885, the hourly
 * sweep): the person who asked is told once, so they can ask again. The name of the person asked
 * and a status word only; deduped per request.
 */
export function safeguardingLeadExpiredIntents(input: {
  nominationId: string;
  /** The person who asked. */
  nominatorUserId: string;
  nomineeName: string;
  at: Iso;
}): NotificationIntent[] {
  const who = input.nomineeName.trim() || "the staff member";
  return [
    notificationIntent("account", "safeguarding_lead_nomination", {
      recipientUserId: input.nominatorUserId,
      dedupeKey: `dsl-nomination:expired:${input.nominationId}:${input.nominatorUserId}`,
      createdAt: input.at,
      title: "Safeguarding lead request ran out",
      body: clip(`No answer from ${who} in 7 days. You can ask again.`),
      data: { change: "expired", nominationId: input.nominationId, forNominee: false },
    }),
  ];
}

/**
 * The 90-day rule for the safeguarding lead role (ACA-2885): a `dsl` grant to someone who asked or
 * cancelled a request lately waits for another academy-wide owner (`confirm_needed`, to the owners
 * who may confirm it), then the person who was refused hears it was confirmed (`confirmed`) and
 * tries again. The grantee's name and a status word only; deduped per confirmation and recipient.
 * ACA-2885 s2: in a one-owner academy Academorix Ops confirms instead (`by: "ops"`): the person
 * refused and the owner hear that Academorix Ops confirmed it (never the operator's reason).
 */
export function safeguardingLeadConfirmIntents(input: {
  confirmationId: string;
  change: "confirm_needed" | "confirmed";
  /** Who would receive the role. */
  subjectName: string;
  /** Resolved server-side, inside the tenant (owners who may confirm, or the person refused). */
  recipientUserIds: readonly string[];
  /** True when the recipient answers on their own request page (an acceptance). */
  forNominee: boolean;
  /** Who confirmed (`confirmed` only): an owner (the default) or Academorix Ops (ACA-2885 s2). */
  by?: "owner" | "ops";
  at: Iso;
}): NotificationIntent[] {
  const who = input.subjectName.trim() || "A staff member";
  const confirmer = input.by === "ops" ? "Academorix Ops" : "An owner";
  const title =
    input.change === "confirm_needed"
      ? "Confirm a safeguarding lead"
      : "Safeguarding lead confirmed";
  const body =
    input.change === "confirm_needed"
      ? `Another owner must confirm before ${who} gets the safeguarding lead role.`
      : `${confirmer} confirmed the safeguarding lead role for ${who}. Try again now.`;
  return unique(input.recipientUserIds).map((recipientUserId) =>
    notificationIntent("account", "safeguarding_lead_nomination", {
      recipientUserId,
      dedupeKey: `dsl-confirmation:${input.change}:${input.confirmationId}:${recipientUserId}`,
      createdAt: input.at,
      title,
      body: clip(body),
      data: {
        change: input.change,
        confirmationId: input.confirmationId,
        forNominee: input.forNominee,
      },
    }),
  );
}

/** A transfer to another team was requested or decided: the team name only. */
export function transferIntents(input: {
  transferId: string;
  change: "requested" | "approved" | "declined";
  teamName?: string;
  athleteId?: string | null;
  recipientUserIds: readonly string[];
  at: Iso;
}): NotificationIntent[] {
  return unique(input.recipientUserIds).map((recipientUserId) =>
    notificationIntent("announcements", "transfer_update", {
      recipientUserId,
      athleteId: input.athleteId ?? null,
      dedupeKey: `transfer:${input.change}:${input.transferId}:${recipientUserId}`,
      createdAt: input.at,
      channels: ["in_app", "push"],
      title:
        input.change === "requested"
          ? "Transfer requested"
          : input.change === "approved"
            ? "Transfer approved"
            : "Transfer declined",
      body: "Open the app for the details.",
      data: {
        transferId: input.transferId,
        change: input.change,
        ...(input.teamName ? { teamName: input.teamName } : {}),
      },
    }),
  );
}
