import {
  coachSessionIntents,
  entitlementNoticeIntent,
  formatMoney,
  invoiceVoidedIntent,
  membershipSuspendedIntent,
  notificationIntent,
  type NoticeSession,
  type NotificationChannel,
  type NotificationIntent,
} from "@academorix/domain";
import { fromPublicId, toPublicId, withTenant } from "@academorix/db";
import { warn } from "encore.dev/log";
import { Subscription } from "encore.dev/pubsub";
import { scheduling, settings } from "~encore/clients";

import {
  attendanceRejected,
  attendanceSubmitted,
  consecutiveAbsenceDetected,
  type AttendanceRejectedV1,
  type AttendanceSubmittedV1,
  type ConsecutiveAbsenceDetectedV1,
} from "../../../../../../academorix/attendance/src/infra/topics";
import {
  entitlementNotice,
  invoiceChanged,
  membershipSuspended,
  refundChanged,
  sessionUnitsExpiring,
  walletCredited,
  type EntitlementNoticeV1,
  type InvoiceChangedV1,
  type MembershipSuspendedV1,
  type RefundChangedV1,
  type SessionUnitsExpiringV1,
  type WalletCreditedV1,
} from "../../../../../../pay/commerce/src/infra/topics";
import {
  guardianLinked,
  offerChanged,
  registrationDecided,
  type GuardianLinkedV1,
  type OfferChangedV1,
  type RegistrationDecidedV1,
} from "../../../../../../academorix/people/src/infra/topics";
import {
  fixtureChanged,
  type FixtureChangedV1,
} from "../../../../../../competitions/competition/src/infra/topics";
import {
  sessionChanged,
  type SessionChangedV1,
} from "../../../../../../academorix/scheduling/src/infra/topics";
import { authAs } from "#lib/synthetic-auth";
import { deliverIntent } from "../services/core.service";
import { getOrm } from "../../../database/orm";

/*
 * Events → intents. Each subscriber builds a typed NotificationIntent (domain payloads) with a
 * stable dedupeKey from the event's own, so a redelivered event notifies once.
 *
 *   commerce.invoice-changed   payments: invoice_issued / payment_received / payment_failed / payment_due
 *   commerce.refund-changed    payments: refund_requested / refund_decided / refund_failed
 *   commerce.wallet-credited   payments: wallet_credit_added
 *   commerce.session-units-expiring  payments: session_units_expiring → the lot's payer
 *   commerce.entitlement-notice  schedule: booking_confirmed / booking_cancelled / booking_changed;
 *                              payments: session_units_low / session_allowance_renewed /
 *                              extra_session_approval / extra_session_charged → the payer
 *                              (spec 058 E.29; copy in the payer's language, see copy.ts)
 *   scheduling.session-changed schedule: session_created / session_changed / session_cancelled; rsvp: rsvp_reminder
 *                              → the athletes' guardians (guardian_links read model); a moved or
 *                              cancelled one also → the session's coaches (in-app + push)
 *   commerce.membership-suspended  payments: membership_suspended → the payer (mandatory)
 *   attendance.attendance-submitted  attendance: marked_absent → guardians of absent athletes
 *   competition.fixture-changed  schedule: fixture_result / fixture_moved → the team's guardians,
 *                              adult athletes and coaches (scheduling.teamAudience)
 *   attendance.attendance-rejected   attendance: register_rejected → the register's submitter
 *   attendance.consecutive-absence-detected  attendance: absence_streak → guardians (count +
 *                              team only) and the staff who took the register
 *   people.offer-changed       announcements: place_offer (enrollment offers) → the guardian
 *   people.guardian-linked     maintains guardian_links
 */

const money = (m: { amountMinor: number; currency: string }) => formatMoney(m);

/**
 * U3: raw values the built-in family copy (family-copy.ts) formats per recipient — an invoice
 * number, a phase, a destination, an audience mark. A spread, so the shared payload types
 * (packages/domain) need no change; the producer's own English text below stays the fallback.
 */
const more = (extra: Record<string, string | number>) => extra;

export async function guardiansOf(
  tenantId: string,
  athleteIds: string[],
): Promise<Map<string, string[]>> {
  if (athleteIds.length === 0) return new Map();
  const rows = await withTenant(await getOrm(), { tenantID: tenantId }, (em) => {
    const tenantUuid = fromPublicId("tenant", tenantId);
    return em.execute<{ athlete_id: string; user_id: string }[]>(
      `SELECT athlete_id::text AS athlete_id, user_id::text AS user_id FROM guardian_links WHERE tenant_id = ?::uuid AND athlete_id = ANY(?::uuid[])`,
      [tenantUuid, `{${athleteIds.map((a) => fromPublicId("athlete", a)).join(",")}}`],
    );
  });
  const out = new Map<string, string[]>();
  for (const r of rows) {
    const a = toPublicId("athlete", r.athlete_id);
    out.set(a, [...(out.get(a) ?? []), toPublicId("user", r.user_id)]);
  }
  return out;
}

/** Handler of `notifications-guardian-links` (exported for tests: `encore test` doesn't deliver Pub/Sub). */
export async function onGuardianLinks(msg: GuardianLinkedV1): Promise<void> {
  await withTenant(await getOrm(), { tenantID: msg.tenantId }, (em) => {
    const tenantUuid = fromPublicId("tenant", msg.tenantId);
    return msg.kind === "linked"
      ? em.execute(
          `INSERT INTO guardian_links (tenant_id, athlete_id, user_id, updated_at)
             VALUES (?, ?, ?, now()) ON CONFLICT DO NOTHING`,
          [tenantUuid, fromPublicId("athlete", msg.athleteId), fromPublicId("user", msg.userId)],
        )
      : em.execute(
          `DELETE FROM guardian_links WHERE tenant_id = ?::uuid AND athlete_id = ? AND user_id = ?`,
          [tenantUuid, fromPublicId("athlete", msg.athleteId), fromPublicId("user", msg.userId)],
        );
  });
}

export const _guardianLinks = new Subscription(guardianLinked, "notifications-guardian-links", {
  handler: onGuardianLinks,
  // One shared 512 MiB instance in production: a seed or import burst must queue, not pile up.
  maxConcurrency: 2,
});

/** The payer's own `payments.receipts.email` for this academy; on (the default) when unreadable. */
async function receiptsByEmail(tenantId: string, userId: string): Promise<boolean> {
  try {
    const set = await settings.effectiveInternal(
      { scope: "user" },
      { authData: authAs({ tenantID: tenantId, userID: userId, name: "Notifications" }) },
    );
    return set.entries.find((e) => e.key === "payments.receipts.email")?.value !== false;
  } catch {
    return true;
  }
}

/** Handler of `notifications-invoices` (exported for tests: `encore test` doesn't deliver Pub/Sub). */
export async function onInvoices(m: InvoiceChangedV1): Promise<void> {
  const base = { recipientUserId: m.payerUserId, athleteId: m.athleteId, createdAt: m.occurredAt };
  const data = {
    invoiceId: m.invoiceId,
    // The invoice number, never the internal id, in the email (money audit D-L4).
    number: m.number,
    amountMinor: m.amountDue.amountMinor,
    currency: m.amountDue.currency,
    dueOn: m.dueOn,
  };
  let intent: NotificationIntent | null = null;
  if (m.kind === "issued" && m.total.amountMinor > 0)
    intent = notificationIntent("payments", "invoice_issued", {
      ...base,
      dedupeKey: `invoice_issued:${m.invoiceId}`,
      title: `Invoice ${m.number}`,
      body: `${money(m.total)} — due ${m.dueOn}.`,
      data: { ...data, ...more({ number: m.number, totalMinor: m.total.amountMinor }) },
    });
  else if (m.kind === "paid")
    intent = notificationIntent("payments", "payment_received", {
      ...base,
      dedupeKey: `payment_received:${m.invoiceId}`,
      title: "Payment received",
      body: `Thanks — ${m.number} is paid.`,
      data: {
        invoiceId: m.invoiceId,
        paymentId: m.invoiceId,
        amountMinor: m.total.amountMinor,
        currency: m.total.currency,
        number: m.number,
        // The invoice's due date, for the receipt's Gmail Invoice markup (ACA-2874).
        dueOn: m.dueOn,
      },
      // Spec 057 V.25: the payer turned receipt emails off (`payments.receipts.email`).
      ...((await receiptsByEmail(m.tenantId, m.payerUserId))
        ? {}
        : { channels: ["in_app", "push"] as NotificationChannel[] }),
    });
  else if (m.kind === "payment_received" && m.paid)
    // Money audit J-L10: a receipt for a part payment too — the amount paid, the balance left and
    // the invoice number. Deduped on this payment's own event key.
    intent = notificationIntent("payments", "payment_received", {
      ...base,
      dedupeKey: m.dedupeKey,
      title: "Payment received",
      body: `Thanks — we received ${money(m.paid)} for ${m.number}. Balance left: ${money(m.amountDue)}.`,
      data: {
        invoiceId: m.invoiceId,
        paymentId: m.dedupeKey,
        amountMinor: m.paid.amountMinor,
        currency: m.paid.currency,
        number: m.number,
        balanceMinor: m.amountDue.amountMinor,
        dueOn: m.dueOn,
      },
      ...((await receiptsByEmail(m.tenantId, m.payerUserId))
        ? {}
        : { channels: ["in_app", "push"] as NotificationChannel[] }),
    });
  else if (m.kind === "payment_failed")
    intent = notificationIntent("payments", "payment_failed", {
      ...base,
      dedupeKey: m.dedupeKey,
      title: "Payment failed",
      body: `We couldn't take ${money(m.amountDue)} for ${m.number}. Update your card to keep the membership active.`,
      data: {
        invoiceId: m.invoiceId,
        amountMinor: m.amountDue.amountMinor,
        currency: m.amountDue.currency,
        dueOn: m.dueOn,
        ...more({ number: m.number }),
      },
    });
  else if (m.kind === "reminder" && m.autopayOn)
    // Spec 057 G8: the heads-up before an autopay charge names the charge day.
    intent = notificationIntent("payments", "payment_due", {
      ...base,
      dedupeKey: m.dedupeKey,
      title: `${m.number}: card payment on ${m.autopayOn}`,
      body: `We'll charge ${money(m.amountDue)} to your saved card on ${m.autopayOn}. Pay before then or change your card in the app.`,
      data: { ...data, autopayOn: m.autopayOn, ...more({ number: m.number }) },
    });
  else if (m.kind === "reminder" || m.kind === "overdue")
    intent = notificationIntent("payments", "payment_due", {
      ...base,
      dedupeKey: m.dedupeKey,
      title:
        m.dayOffset > 0 || m.kind === "overdue"
          ? `${m.number} is overdue`
          : `${m.number} is due ${m.dayOffset === 0 ? "today" : "soon"}`,
      // Billing day 1 (item 10): an overdue reminder names the "Pay by" day (due + grace).
      body:
        m.payBy && (m.dayOffset > 0 || m.kind === "overdue")
          ? `${money(m.amountDue)} was due on ${m.dueOn}. Pay by ${m.payBy} to keep the membership active.`
          : `${money(m.amountDue)} due on ${m.dueOn}.`,
      data: {
        ...data,
        ...(m.payBy ? { payBy: m.payBy } : {}),
        ...more({
          number: m.number,
          phase:
            m.dayOffset > 0 || m.kind === "overdue"
              ? "overdue"
              : m.dayOffset === 0
                ? "today"
                : "soon",
        }),
      },
    });
  else if (m.kind === "voided" && m.amountDue.amountMinor > 0)
    // An unpaid invoice was voided: nothing is owed on it any more (one notice per invoice).
    intent = invoiceVoidedIntent({
      recipientUserId: m.payerUserId,
      invoiceId: m.invoiceId,
      athleteId: m.athleteId,
      at: m.occurredAt,
    });
  if (intent) await deliverIntent(m.tenantId, intent);
}

export const _invoices = new Subscription(invoiceChanged, "notifications-invoices", {
  handler: onInvoices,
  // One shared 512 MiB instance in production: a seed or import burst must queue, not pile up.
  maxConcurrency: 2,
});

/** Handler of `notifications-refunds` (exported for tests: `encore test` doesn't deliver Pub/Sub). */
export async function onRefunds(m: RefundChangedV1): Promise<void> {
  if (m.kind === "resolved") return; // a wallet reissue notifies as its own refund
  const base = { recipientUserId: m.payerUserId, createdAt: m.occurredAt };
  const data = {
    refundId: m.refundId,
    amountMinor: m.amount.amountMinor,
    currency: m.amount.currency,
    // The credit note number is the reference the family sees (money audit D-L1), never refund_….
    ...(m.creditNoteNumber ? { creditNoteNumber: m.creditNoteNumber } : {}),
  };
  const intent =
    m.kind === "failed"
      ? // No card details: the payer only learns it didn't go through and that the academy follows up.
        notificationIntent("payments", "refund_failed", {
          ...base,
          dedupeKey: m.dedupeKey,
          title: "Refund didn't go through",
          body: `We couldn't return ${money(m.amount)} to your card. The academy will be in touch to settle it another way.`,
          data: { ...data, ...(m.orderId ? { orderId: m.orderId } : {}) },
        })
      : m.kind === "requested"
        ? notificationIntent("payments", "refund_requested", {
            ...base,
            dedupeKey: m.dedupeKey,
            title: "Refund request received",
            body: `We've received your refund request for ${money(m.amount)}. We'll let you know once it's reviewed.`,
            data: { ...data, ...(m.orderId ? { orderId: m.orderId } : {}) },
          })
        : notificationIntent("payments", "refund_decided", {
            ...base,
            dedupeKey: m.dedupeKey,
            title: m.kind === "processed" ? "Refund issued" : "Refund request declined",
            body:
              m.kind === "processed"
                ? m.destination === "card"
                  ? `${money(m.amount)} is on its way to your card (5–10 days).`
                  : m.destination === "wallet"
                    ? `${money(m.amount)} is on its way to your wallet.`
                    : `${money(m.amount)} has been paid back to you by the academy.`
                : "Your refund request was declined. Open the order for details.",
            data: {
              ...data,
              approved: m.kind === "processed",
              ...(m.kind === "processed"
                ? m.destination === "card" || m.destination === "wallet"
                  ? more({ destination: m.destination })
                  : {}
                : {}),
            },
          });
  await deliverIntent(m.tenantId, intent);
}

export const _refunds = new Subscription(refundChanged, "notifications-refunds", {
  handler: onRefunds,
});

/** Handler of `notifications-wallet` (exported for tests: `encore test` doesn't deliver Pub/Sub). */
export async function onWallet(m: WalletCreditedV1): Promise<void> {
  if (m.source === "refund") return; // the refund notice already says where the money went
  await deliverIntent(
    m.tenantId,
    notificationIntent("payments", "wallet_credit_added", {
      recipientUserId: m.payerUserId,
      createdAt: m.occurredAt,
      dedupeKey: m.dedupeKey,
      title: `${money(m.amount)} added to your wallet`,
      body: m.expiresOn ? `${m.reason}. Use it by ${m.expiresOn}.` : `${m.reason}.`,
      data: {
        grantId: m.grantId,
        amountMinor: m.amount.amountMinor,
        currency: m.amount.currency,
        ...(m.expiresOn ? { expiresOn: m.expiresOn } : {}),
        reason: m.reason,
      },
    }),
  );
}

export const _wallet = new Subscription(walletCredited, "notifications-wallet", {
  handler: onWallet,
});

/** Handler of `notifications-session-units` (exported for tests: `encore test` doesn't deliver Pub/Sub). */
export async function onUnitsExpiring(m: SessionUnitsExpiringV1): Promise<void> {
  const when = m.daysLeft === 1 ? "tomorrow" : `in ${m.daysLeft} days`;
  await deliverIntent(
    m.tenantId,
    notificationIntent("payments", "session_units_expiring", {
      recipientUserId: m.payerUserId,
      athleteId: m.athleteId,
      createdAt: m.occurredAt,
      dedupeKey: m.dedupeKey,
      // No child name: the athlete id rides in the intent, the app shows whose lot it is.
      title: `${m.units} unused ${m.units === 1 ? "session expires" : "sessions expire"} ${when}`,
      body: `Book a session by ${m.expiresOn} to use ${m.units === 1 ? "it" : "them"}.`,
      data: {
        grantId: m.grantId,
        units: m.units,
        expiresOn: m.expiresOn,
        daysLeft: m.daysLeft,
      },
    }),
  );
}

/**
 * Handler of `notifications-entitlement-notices` (exported for tests). A funded booking's
 * confirmed / cancelled notice is THE booking notice (scheduling's seat notice is skipped for it,
 * see scheduling-notices.ts), so it carries the seat fields too: the session's title and start,
 * read here from scheduling. A failed read keeps the funding's own start and the word "Session".
 */
export async function onEntitlementNotice(m: EntitlementNoticeV1): Promise<void> {
  const { tenantId, ...notice } = m;
  let session: NoticeSession | null = null;
  if (
    (notice.kind === "booking_confirmed" || notice.kind === "booking_cancelled") &&
    notice.sessionId
  )
    try {
      const info = await scheduling.sessionInfo(
        { eventId: notice.sessionId },
        { authData: authAs({ tenantID: tenantId, name: "Notifications" }) },
      );
      session = { title: info.event.title, startsAt: info.event.startsAt };
    } catch (e) {
      warn("funded booking's session not resolved", {
        error: e instanceof Error ? e.constructor.name : "error",
      });
    }
  const intent = entitlementNoticeIntent(notice, session);
  if (!intent) return; // a notice missing its kind's fields is dropped, never sent half-empty
  await deliverIntent(tenantId, intent);
}

export const _entitlementNotices = new Subscription(
  entitlementNotice,
  "notifications-entitlement-notices",
  { handler: onEntitlementNotice },
);

export const _unitsExpiring = new Subscription(
  sessionUnitsExpiring,
  "notifications-session-units",
  {
    handler: onUnitsExpiring,
  },
);

/**
 * Handler of `notifications-membership-suspended` (exported for tests): one mandatory notice to
 * the payer, deduped on the event's key (membership + invoice). No child name.
 */
export async function onMembershipSuspended(m: MembershipSuspendedV1): Promise<void> {
  await deliverIntent(
    m.tenantId,
    membershipSuspendedIntent({
      dedupeKey: m.dedupeKey,
      payerUserId: m.payerUserId,
      athleteId: m.athleteId,
      membershipId: m.membershipId,
      invoiceId: m.invoiceId,
      bookingsCancelled: m.bookingsCancelled,
      membershipCount: m.membershipCount,
      at: m.occurredAt,
    }),
  );
}

export const _membershipSuspended = new Subscription(
  membershipSuspended,
  "notifications-membership-suspended",
  { handler: onMembershipSuspended },
);

/** Handler of `notifications-sessions` (exported for tests: `encore test` doesn't deliver Pub/Sub). */
export async function onSessions(m: SessionChangedV1): Promise<void> {
  const guardians = await guardiansOf(m.tenantId, m.athleteIds);
  for (const [athleteId, users] of guardians)
    for (const userId of users) {
      const base = { recipientUserId: userId, athleteId, createdAt: m.occurredAt };
      const key = `${m.dedupeKey}:${userId}:${athleteId}`;
      const intent =
        m.kind === "created"
          ? notificationIntent("schedule", "session_created", {
              ...base,
              dedupeKey: key,
              title: `New session: ${m.title}`,
              body: `${m.startsAt.slice(0, 16).replace("T", " ")}`,
              data: {
                eventId: m.eventId,
                startsAt: m.startsAt,
                endsAt: m.endsAt,
                title: m.title,
                ...(m.venue ? { venue: m.venue } : {}),
              },
            })
          : m.kind === "moved"
            ? notificationIntent("schedule", "session_changed", {
                ...base,
                dedupeKey: key,
                title: `Moved: ${m.title}`,
                body: `Now ${m.startsAt.slice(0, 16).replace("T", " ")}${m.previousStartsAt ? ` (was ${m.previousStartsAt.slice(0, 16).replace("T", " ")})` : ""}.`,
                data: {
                  eventId: m.eventId,
                  startsAt: m.startsAt,
                  endsAt: m.endsAt,
                  title: m.title,
                  ...(m.venue ? { venue: m.venue } : {}),
                  ...(m.previousStartsAt ? { previousStartsAt: m.previousStartsAt } : {}),
                },
              })
            : m.kind === "cancelled"
              ? notificationIntent("schedule", "session_cancelled", {
                  ...base,
                  dedupeKey: key,
                  title: `Cancelled: ${m.title}`,
                  body: m.reason ?? "This session won't go ahead.",
                  data: {
                    eventId: m.eventId,
                    startsAt: m.startsAt,
                    endsAt: m.endsAt,
                    title: m.title,
                    ...(m.venue ? { venue: m.venue } : {}),
                    ...(m.reason ? { reason: m.reason } : {}),
                  },
                })
              : notificationIntent("rsvp", "rsvp_reminder", {
                  ...base,
                  dedupeKey: key,
                  title: `Going to ${m.title}?`,
                  body: "Let the coach know if your child is coming.",
                  data: { eventId: m.eventId, startsAt: m.startsAt, title: m.title },
                });
      await deliverIntent(m.tenantId, intent);
    }
  await notifyCoaches(m, new Set([...guardians.values()].flat()));
}

/**
 * A moved or cancelled session also reaches the session's coaches (in-app + push; the families
 * above are told as before). Coaches are resolved server-side, inside the tenant, from the
 * session's own staff ids; one who is also a guardian of an athlete in it already has a notice.
 * Best effort: a failure here never undoes the families' notices or fails the event.
 */
async function notifyCoaches(m: SessionChangedV1, alreadyTold: ReadonlySet<string>): Promise<void> {
  if ((m.kind !== "moved" && m.kind !== "cancelled") || !m.coachStaffIds?.length) return;
  try {
    const { users } = await scheduling.staffUsers(
      { staffIds: m.coachStaffIds },
      { authData: authAs({ tenantID: m.tenantId, name: "Notifications" }) },
    );
    const intents = coachSessionIntents({
      kind: m.kind,
      dedupeKey: m.dedupeKey,
      eventId: m.eventId,
      title: m.title,
      startsAt: m.startsAt,
      endsAt: m.endsAt,
      previousStartsAt: m.previousStartsAt,
      venue: m.venue,
      reason: m.reason,
      coachUserIds: users.map((u) => u.userId).filter((id) => !alreadyTold.has(id)),
      at: m.occurredAt,
    });
    for (const intent of intents)
      await deliverIntent(m.tenantId, intent).catch((e: unknown) =>
        warn("coach session notice not delivered", {
          error: e instanceof Error ? e.constructor.name : "error",
        }),
      );
  } catch (e) {
    warn("coach session notice not delivered", {
      error: e instanceof Error ? e.constructor.name : "error",
    });
  }
}

export const _sessions = new Subscription(sessionChanged, "notifications-sessions", {
  handler: onSessions,
});

/** Handler of `notifications-absences` (exported for tests: `encore test` doesn't deliver Pub/Sub). */
export async function onAbsences(m: AttendanceSubmittedV1): Promise<void> {
  const guardians = await guardiansOf(m.tenantId, m.absentAthleteIds);
  for (const [athleteId, users] of guardians)
    for (const userId of users)
      await deliverIntent(
        m.tenantId,
        notificationIntent("attendance", "marked_absent", {
          recipientUserId: userId,
          athleteId,
          createdAt: m.occurredAt,
          dedupeKey: `absent:${m.eventId}:${athleteId}:${userId}`,
          title: "Marked absent",
          body: "Your child was marked absent today. Let the coach know if that's wrong.",
          data: { eventId: m.eventId, title: "Session" },
        }),
      );
}

/**
 * Late marks on a submitted register (notification gaps audit, "Later"): the athlete's guardians
 * hear "marked late", in-app and push, no minutes and no session detail. The dedupe key is the
 * session, the athlete and the guardian, so a re-confirmed register never repeats it.
 * Handler of `notifications-late-marks`.
 */
export async function onLateMarks(m: AttendanceSubmittedV1): Promise<void> {
  const late = (m.marks ?? []).filter((x) => x.status === "late").map((x) => x.athleteId);
  if (late.length === 0) return;
  const guardians = await guardiansOf(m.tenantId, late);
  for (const [athleteId, users] of guardians)
    for (const userId of users)
      await deliverIntent(
        m.tenantId,
        notificationIntent("attendance", "marked_late", {
          recipientUserId: userId,
          athleteId,
          createdAt: m.occurredAt,
          dedupeKey: `late:${m.eventId}:${athleteId}:${userId}`,
          channels: ["in_app", "push"],
          title: "Marked late",
          body: "Your child was marked late today.",
          data: { eventId: m.eventId, title: "Session" },
        }),
      ).catch((e: unknown) =>
        warn("late notice not delivered", {
          error: e instanceof Error ? e.constructor.name : "error",
        }),
      );
}

export const _lateMarks = new Subscription(attendanceSubmitted, "notifications-late-marks", {
  handler: onLateMarks,
});

export const _absences = new Subscription(attendanceSubmitted, "notifications-absences", {
  handler: onAbsences,
});

/** Handler of `notifications-register-rejected` (2.61): the submitter is asked to correct it. */
export async function onRegisterRejected(m: AttendanceRejectedV1): Promise<void> {
  await deliverIntent(
    m.tenantId,
    notificationIntent("attendance", "register_rejected", {
      recipientUserId: m.submittedBy,
      createdAt: m.occurredAt,
      dedupeKey: m.dedupeKey,
      title: "Register needs correction",
      body: m.reason.slice(0, 90),
      data: { eventId: m.eventId, title: m.title, reason: m.reason },
    }),
  );
}

export const _registerRejected = new Subscription(
  attendanceRejected,
  "notifications-register-rejected",
  { handler: onRegisterRejected },
);

/**
 * Handler of `notifications-absence-streaks` (2.61): the athlete's guardians get the count and
 * the team only; the staff who took the register get an inbox row.
 */
export async function onAbsenceStreak(m: ConsecutiveAbsenceDetectedV1): Promise<void> {
  const data = {
    athleteId: m.athleteId,
    teamId: m.teamId,
    teamName: m.teamName,
    count: m.count,
  };
  const guardians = (await guardiansOf(m.tenantId, [m.athleteId])).get(m.athleteId) ?? [];
  for (const userId of guardians)
    await deliverIntent(
      m.tenantId,
      notificationIntent("attendance", "absence_streak", {
        recipientUserId: userId,
        athleteId: m.athleteId,
        createdAt: m.occurredAt,
        dedupeKey: `${m.dedupeKey}:${userId}`,
        title: `Missed ${m.count} sessions in a row`,
        body: `Your child has missed ${m.count} ${m.teamName} sessions in a row. Let the coach know if anything's wrong.`,
        data: { ...data, ...more({ audience: "guardian" }) },
      }),
    );
  for (const userId of m.coachUserIds)
    if (!guardians.includes(userId))
      await deliverIntent(
        m.tenantId,
        notificationIntent("attendance", "absence_streak", {
          recipientUserId: userId,
          athleteId: m.athleteId,
          createdAt: m.occurredAt,
          dedupeKey: `${m.dedupeKey}:${userId}`,
          title: `${m.count} absences in a row`,
          body: `An athlete in ${m.teamName} has missed ${m.count} sessions in a row.`,
          data,
        }),
      );
}

export const _absenceStreaks = new Subscription(
  consecutiveAbsenceDetected,
  "notifications-absence-streaks",
  { handler: onAbsenceStreak },
);

/** Handler of `notifications-offers` (exported for tests: `encore test` doesn't deliver Pub/Sub). */
export async function onOffers(m: OfferChangedV1): Promise<void> {
  if (!["sent", "extended", "expired", "withdrawn"].includes(m.kind)) return;
  const title =
    m.kind === "sent" || m.kind === "extended"
      ? `A place for ${m.childFirstName} in ${m.teamName}`
      : m.kind === "expired"
        ? `The offer for ${m.childFirstName} has expired`
        : `The offer for ${m.childFirstName} was withdrawn`;
  await deliverIntent(
    m.tenantId,
    notificationIntent("announcements", "place_offer", {
      recipientUserId: m.guardianUserId,
      createdAt: m.occurredAt,
      dedupeKey: m.dedupeKey,
      title,
      body:
        m.kind === "sent" || m.kind === "extended"
          ? `Accept by ${m.expiresAt.slice(0, 10)} to keep the place.`
          : "Contact the academy if you still want a place.",
      data: { offerId: m.offerId, teamName: m.teamName, status: m.kind, expiresAt: m.expiresAt },
    }),
  );
}

export const _offers = new Subscription(offerChanged, "notifications-offers", {
  handler: onOffers,
});

/** Handler of `notifications-registration-decisions` (exported for tests). */
export async function onRegistrationDecided(m: RegistrationDecidedV1): Promise<void> {
  const team = m.teamName ? ` in ${m.teamName}` : "";
  const [title, body] =
    m.decision === "accepted"
      ? [`${m.childFirstName} has a place${team}`, "Welcome. Your first invoice follows shortly."]
      : m.decision === "waitlisted"
        ? [
            `${m.childFirstName} is on the waiting list${team}`,
            "We'll offer a place as soon as one opens.",
          ]
        : [`Update on ${m.childFirstName}'s registration`, "Contact the academy for details."];
  await deliverIntent(
    m.tenantId,
    notificationIntent("announcements", "registration_decided", {
      recipientUserId: m.guardianUserId,
      createdAt: m.occurredAt,
      dedupeKey: m.dedupeKey,
      title,
      body,
      data: {
        registrationId: m.registrationId,
        decision: m.decision,
        ...(m.teamName ? { teamName: m.teamName } : {}),
      },
    }),
  );
}

export const _registrationDecisions = new Subscription(
  registrationDecided,
  "notifications-registration-decisions",
  { handler: onRegistrationDecided },
);

/**
 * Handler of `notifications-fixtures` (exported for tests). Results and moves only: a new or
 * cancelled fixture already reaches families as scheduling's match session. No child name.
 */
export async function onFixtures(m: FixtureChangedV1): Promise<void> {
  if (m.version !== 1) return;
  const result = m.kind === "result" ? m.result : null;
  if (m.kind !== "moved" && !result) return;
  const { teamName, users } = await scheduling.teamAudience(
    { teamId: m.teamId },
    { authData: authAs({ tenantID: m.tenantId, name: "Notifications" }) },
  );
  const vs = m.opponent ? ` vs ${m.opponent}` : "";
  for (const { userId } of users) {
    const base = { recipientUserId: userId, createdAt: m.occurredAt };
    // m.dedupeKey is `${kind}:${fixtureId}:${version}`: one item per user per fixture change.
    const dedupeKey = `fixture:${m.dedupeKey}:${userId}`;
    const intent = result
      ? notificationIntent("schedule", "fixture_result", {
          ...base,
          dedupeKey,
          title: `${teamName} ${result.ours}–${result.theirs}${vs}`,
          body: m.competitionName,
          data: {
            fixtureId: m.fixtureId,
            teamName,
            ...(m.opponent ? { opponent: m.opponent } : {}),
            ours: result.ours,
            theirs: result.theirs,
            outcome: result.outcome,
          },
        })
      : notificationIntent("schedule", "fixture_moved", {
          ...base,
          dedupeKey,
          title: `Fixture moved to ${m.startsAt.slice(0, 16).replace("T", " ")}`,
          body: `${teamName}${vs}${m.venue ? ` · ${m.venue}` : ""}`,
          data: {
            fixtureId: m.fixtureId,
            teamName,
            startsAt: m.startsAt,
            endsAt: m.endsAt,
            ...(m.venue ? { venue: m.venue } : {}),
            ...(m.opponent ? { opponent: m.opponent } : {}),
          },
        });
    await deliverIntent(m.tenantId, intent);
  }
}

export const _fixtures = new Subscription(fixtureChanged, "notifications-fixtures", {
  handler: onFixtures,
});
