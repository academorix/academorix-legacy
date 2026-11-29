import { notificationIntent, type NotificationIntent } from "../comms/notifications";
import { formatMoney, type Money } from "../billing/billing";
import type { Iso } from "../core/ids";
import type { RefundDestination } from "./refunds";

/*
 * Commerce never sends anything: it emits typed `NotificationIntent`s (payments
 * category) for the notification center to deliver under the recipient's preferences.
 * Payloads carry ids and amounts only — no card data, no PII beyond the recipient id.
 */

interface Base {
  recipientUserId: string;
  at: Iso;
}

export const refundRequestedIntent = (
  i: Base & { refundId: string; orderId?: string; amount: Money },
): NotificationIntent =>
  notificationIntent("payments", "refund_requested", {
    dedupeKey: `refund_requested:${i.refundId}:${i.recipientUserId}`,
    recipientUserId: i.recipientUserId,
    title: "Refund request received",
    body: `We've received your refund request for ${formatMoney(i.amount)}. We'll let you know once it's reviewed.`,
    createdAt: i.at,
    data: {
      refundId: i.refundId,
      orderId: i.orderId,
      amountMinor: i.amount.amountMinor,
      currency: i.amount.currency,
    },
  });

export const refundDecidedIntent = (
  i: Base & { refundId: string; approved: boolean; amount: Money; destination: RefundDestination },
): NotificationIntent =>
  notificationIntent("payments", "refund_decided", {
    dedupeKey: `refund_decided:${i.refundId}`,
    recipientUserId: i.recipientUserId,
    title: i.approved ? "Refund approved" : "Refund request declined",
    body: i.approved
      ? `${formatMoney(i.amount)} is on its way ${i.destination === "card" ? "to your card (5–10 days)" : "to your wallet"}.`
      : "Your refund request was declined. Open the order for details.",
    createdAt: i.at,
    data: {
      refundId: i.refundId,
      approved: i.approved,
      amountMinor: i.amount.amountMinor,
      currency: i.amount.currency,
    },
  });

export const walletCreditIntent = (
  i: Base & { grantId: string; amount: Money; reason: string; expiresOn: string | null },
): NotificationIntent =>
  notificationIntent("payments", "wallet_credit_added", {
    dedupeKey: `wallet_credit:${i.grantId}`,
    recipientUserId: i.recipientUserId,
    title: `${formatMoney(i.amount)} added to your wallet`,
    body: i.expiresOn ? `${i.reason}. Use it by ${i.expiresOn}.` : `${i.reason}.`,
    createdAt: i.at,
    data: {
      grantId: i.grantId,
      amountMinor: i.amount.amountMinor,
      currency: i.amount.currency,
      ...(i.expiresOn ? { expiresOn: i.expiresOn } : {}),
    },
  });

export const orderUpdatedIntent = (
  i: Base & { orderId: string; number: string; status: string },
): NotificationIntent =>
  notificationIntent("payments", "order_updated", {
    dedupeKey: `order:${i.orderId}:${i.status}`,
    recipientUserId: i.recipientUserId,
    title: `Order ${i.number} ${i.status.replace(/_/g, " ")}`,
    body: `Your order ${i.number} is now ${i.status.replace(/_/g, " ")}.`,
    createdAt: i.at,
    data: { orderId: i.orderId, status: i.status },
  });

export const returnUpdatedIntent = (
  i: Base & { returnId: string; orderId: string; status: string; item: string },
): NotificationIntent =>
  notificationIntent("payments", "return_updated", {
    dedupeKey: `return:${i.returnId}:${i.status}`,
    recipientUserId: i.recipientUserId,
    title: `Return ${i.status.replace(/_/g, " ")}`,
    body: `Your return for ${i.item} is ${i.status.replace(/_/g, " ")}.`,
    createdAt: i.at,
    data: { returnId: i.returnId, orderId: i.orderId, status: i.status },
  });

export const caseUpdatedIntent = (
  i: Base & { caseId: string; number: string; status: string },
): NotificationIntent =>
  notificationIntent("payments", "case_updated", {
    dedupeKey: `case:${i.caseId}:${i.status}:${i.at}`,
    recipientUserId: i.recipientUserId,
    title: `Case ${i.number} ${i.status.replace(/_/g, " ")}`,
    body: `There's an update on your case ${i.number}.`,
    createdAt: i.at,
    data: { caseId: i.caseId, status: i.status },
  });
