import {
  disputeOpenedIntents,
  membershipPausedIntent,
  ORDER_NOTICE_STATUSES,
  orderUpdatedIntent,
  planCancelledIntent,
  RETURN_NOTICE_STATUSES,
  returnUpdatedIntent,
  type NotificationIntent,
} from "@academorix/domain";
import { warn } from "encore.dev/log";
import { Subscription } from "encore.dev/pubsub";
import { iam } from "~encore/clients";

import {
  commerceNotice,
  type CommerceNoticeV1,
} from "../../../../../../academorix/money/commerce/src/infra/topics";
import { authAs } from "#lib/synthetic-auth";
import { deliverIntent } from "../services/core.service";

/*
 * `commerce.commerce-notice` → intents (notification gaps audit, 2026-11-11):
 *
 *   dispute_opened     a chargeback with a reply deadline → the academy's finance staff (holders of
 *                      `disputes.manage` whose grant covers the invoice's scope), in-app + email
 *   plan_cancelled     staff cancelled a payment plan → the plan's payer, in-app + email (asks for
 *                      a "Let AI draft this" billing hint, in-app only, plan ai-full-scope §5)
 *   membership_paused  staff paused a membership (freeze or injury; the reason is never carried) →
 *                      the payer, in-app + email
 *   order_updated      staff moved a shop order to fulfilled / completed / cancelled → the payer,
 *                      in-app + push (NL6); the order number and status, no item, size or amount
 *   return_updated     staff moved a return to approved / rejected / received / exchanged → the
 *                      payer who asked, in-app + push (NL6); the order number, never the item
 *                      (a printed kit line can carry a name) or the reason; a refund has its own
 *                      notice
 *
 * Payer notices are family notices: an academy in setup mode or a sandbox reaches them in-app only
 * (`deliverIntent`). Recipients are resolved inside the tenant, never from the event's request.
 */

/** The intents for a notice given its resolved finance staff (pure; tested). */
export function commerceNoticeIntents(
  m: CommerceNoticeV1,
  financeUserIds: readonly string[],
): NotificationIntent[] {
  if (m.kind === "dispute_opened")
    return m.amountMinor && m.currency && m.dueBy
      ? disputeOpenedIntents({
          disputeId: m.refId,
          amountMinor: m.amountMinor,
          currency: m.currency,
          dueBy: m.dueBy,
          recipientUserIds: financeUserIds,
          at: m.occurredAt,
        })
      : [];
  if (!m.payerUserId) return [];
  // In-app + push: a status change, not an email (the builders leave the channels to the matrix).
  const ip = (i: NotificationIntent): NotificationIntent => ({
    ...i,
    channels: ["in_app", "push"],
  });
  const number = m.orderNumber?.trim() || "your order";
  if (m.kind === "order_updated")
    return (ORDER_NOTICE_STATUSES as readonly string[]).includes(m.status ?? "")
      ? [
          ip(
            orderUpdatedIntent({
              recipientUserId: m.payerUserId,
              orderId: m.refId,
              number,
              status: m.status!,
              at: m.occurredAt,
            }),
          ),
        ]
      : [];
  if (m.kind === "return_updated")
    return (RETURN_NOTICE_STATUSES as readonly string[]).includes(m.status ?? "") && m.orderId
      ? [
          ip(
            returnUpdatedIntent({
              recipientUserId: m.payerUserId,
              returnId: m.refId,
              orderId: m.orderId,
              status: m.status!,
              // The order number, never the item: a printed kit line can carry a child's name.
              item: m.orderNumber?.trim() ? `order ${m.orderNumber.trim()}` : "your order",
              at: m.occurredAt,
            }),
          ),
        ]
      : [];
  return m.kind === "plan_cancelled"
    ? [
        {
          ...planCancelledIntent({
            recipientUserId: m.payerUserId,
            planId: m.refId,
            at: m.occurredAt,
          }),
          // "Let AI draft this" (§5): what to do next about the plan. Attached to the inbox item
          // only if the assistant allows it for the payer (`ai.hints`); never in the email.
          ai: { kind: "family.billing", recordRef: m.refId },
        },
      ]
    : m.from && m.until
      ? [
          membershipPausedIntent({
            recipientUserId: m.payerUserId,
            membershipId: m.refId,
            athleteId: m.athleteId,
            from: m.from,
            until: m.until,
            at: m.occurredAt,
          }),
        ]
      : [];
}

export async function onCommerceNotice(m: CommerceNoticeV1): Promise<void> {
  if (m.version !== 1) return;
  let finance: string[] = [];
  if (m.kind === "dispute_opened") {
    try {
      const { holders } = await iam.permissionHolders(
        { permission: "disputes.manage", coversPath: m.scopePath },
        { authData: authAs({ tenantID: m.tenantId, name: "Dispute notices" }) },
      );
      finance = holders.map((h) => h.userId);
    } catch (e) {
      warn("dispute notice recipients not resolved", {
        error: e instanceof Error ? e.constructor.name : "error",
      });
      throw e; // retried: a deadline must not be missed
    }
  }
  for (const intent of commerceNoticeIntents(m, finance)) await deliverIntent(m.tenantId, intent);
}

export const _commerceNotices = new Subscription(commerceNotice, "notifications-commerce-notice", {
  handler: onCommerceNotice,
});
