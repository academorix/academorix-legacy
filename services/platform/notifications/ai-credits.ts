import { notificationIntent } from "@academorix/domain";
import { Subscription } from "encore.dev/pubsub";

import { aiCreditAlert, type AiCreditAlertV1 } from "../ai/events";
import { deliverIntent, type DeliverResult } from "./core";

/*
 * `ai.ai-credit-alert` → `account.ai_credits_low` (80%) / `account.ai_credits_used_up` (100%) for
 * each recipient (owners / admins who can edit academy settings or billing; ADR 0038 §9). In-app
 * and email only — never push, so nothing shows on a locked screen. Numbers only: never a member,
 * a question or a child. Redelivery-safe: the dedupe key is (month, threshold), and ai sends each
 * (tenant, month, threshold) once.
 */

const day = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    timeZone: "UTC",
  });

const n = (v: number) => v.toLocaleString("en-US");

export function aiCreditAlertCopy(
  m: Pick<AiCreditAlertV1, "threshold" | "used" | "limit" | "resetsAt">,
) {
  if (m.threshold >= 100)
    return {
      title: "This month's AI credits are used up",
      body: `Your academy has used all of this month's AI credits (${n(m.used)} of ${n(m.limit)}). Academorix AI is paused until ${day(m.resetsAt)} or until you add credits.`,
    };
  return {
    title: "80% of this month's AI credits used",
    body: `Your academy has used ${n(m.used)} of this month's ${n(m.limit)} AI credits. They reset on ${day(m.resetsAt)}.`,
  };
}

/** The one intent for one recipient: in-app and email only, numbers only. */
export function aiCreditAlertIntent(m: AiCreditAlertV1, userId: string) {
  const kind = m.threshold >= 100 ? "ai_credits_used_up" : "ai_credits_low";
  return notificationIntent("account", kind, {
    recipientUserId: userId,
    createdAt: m.occurredAt,
    dedupeKey: `ai_credits:${m.month}:${m.threshold}`,
    channels: ["in_app", "email"],
    ...aiCreditAlertCopy(m),
    data: { month: m.month, used: m.used, limit: m.limit, resetsAt: m.resetsAt },
  });
}

/** Deliver to each recipient once; answers each delivery's result (redeliveries are duplicates). */
export async function onAiCreditAlert(m: AiCreditAlertV1): Promise<DeliverResult[]> {
  if (m.version !== 1) return [];
  const out: DeliverResult[] = [];
  for (const userId of new Set(m.recipientUserIds))
    out.push(await deliverIntent(m.tenantId, aiCreditAlertIntent(m, userId)));
  return out;
}

export const _aiCreditAlerts = new Subscription(aiCreditAlert, "notifications-ai-credit-alert", {
  handler: async (m) => {
    await onAiCreditAlert(m);
  },
});
