import {
  createAsyncStep,
  createStep,
  createWorkflowEngine,
  defineWorkflow,
  StepResponse,
} from "@academorix/workflows";
import type { EntityManager } from "@mikro-orm/postgresql";

import { workflowLogging } from "../../lib/workflows";
import { fallbackAfterAsyncFailure, onWhatsAppSent } from "./core";
import { DeliveryRow, NotificationRow } from "./entities";
import {
  deliveryUpdated,
  inboundKeyword,
  type DeliveryUpdatedV1,
  type InboundKeywordV1,
} from "./events";
import { getOrm } from "./orm";

/*
 * notifications' durable workflows (@academorix/workflows, backlog 14.15 adopter 1 = 13.2).
 *
 *   whatsapp-delivery   A transactional WhatsApp message the provider accepted (`sent`) waits up
 *                       to 10 minutes for Meta's receipt (an async step the status webhook
 *                       completes). Delivered or read: done. Failed (e.g. not on WhatsApp) or no
 *                       receipt in 10 minutes: fall back to SMS, then email — the same chain
 *                       `withFallback` runs for a synchronous bounce, recorded on the same
 *                       delivery row. Marketing never falls back (each channel has its own
 *                       consent), so marketing deliveries never start a run.
 *
 * Runs are started in the same transaction as the delivery's `sent` (dispatchDue), so a run exists
 * exactly when the delivery committed; the status webhook completes the wait in its transaction.
 * The workflow input and the run key are ids only — never a number, a name or a message body.
 */

export interface WhatsAppDeliveryInput {
  deliveryId: string;
  notificationId: string;
}

/** What the status webhook reports: `delivered` (incl. read) or `failed` with Meta's reason. */
export interface WhatsAppReceipt {
  status: "delivered" | "failed";
  error: string | null;
}

export const WHATSAPP_WAIT = "10m";

const awaitReceipt = createAsyncStep<WhatsAppReceipt>()(
  "await-receipt",
  (i: WhatsAppDeliveryInput) => ({ deliveryId: i.deliveryId }),
  null,
  // No receipt in time is a permanent failure of the wait, not of the run: the fallback follows.
  { timeout: WHATSAPP_WAIT, continueOnPermanentFailure: true },
);

const fallBack = createStep(
  "fall-back",
  async (i: WhatsAppDeliveryInput & { reason: string }, ctx) => {
    const dl = await ctx.tx.findOne(DeliveryRow, { id: i.deliveryId as never });
    // Delivered meanwhile (a late receipt), or the row already moved on (a retry, an erasure).
    if (!dl || dl.channel !== "whatsapp" || dl.status !== "sent") return StepResponse.skip();
    const note = await ctx.tx.findOne(NotificationRow, { id: i.notificationId as never });
    if (!note || note.category === "marketing") return StepResponse.skip();
    const out = await fallbackAfterAsyncFailure(
      ctx.tx,
      ctx.run.tenantId,
      dl,
      note,
      ctx.now,
      i.reason,
    );
    await ctx.tx.flush();
    return { channel: dl.channel, status: out.status };
  },
  null,
  // A send costs money and reaches a person: never repeat it because a worker died mid-send.
  { maxRetries: 0, idempotent: false },
);

export const whatsappDelivery = defineWorkflow<WhatsAppDeliveryInput>("whatsapp-delivery", {
  title: "WhatsApp delivery check",
  facts: (i) => ({ delivery: i.deliveryId, notification: i.notificationId }),
})
  .step(awaitReceipt, ({ input }) => input)
  .when(
    (acc) => acc["await-receipt"]?.status !== "delivered",
    (b) =>
      b.step(fallBack, (acc) => ({
        ...acc.input,
        // The fallback log prefixes the channel: "whatsapp: <reason>".
        reason:
          acc["await-receipt"]?.status === "failed"
            ? (acc["await-receipt"].error ?? "undelivered")
            : `no delivery receipt within ${WHATSAPP_WAIT}`,
      })),
  )
  .build();

/** The receipt an async step is waiting for — `await-receipt` of the run keyed by the delivery. */
export const receiptRef = (deliveryId: string) => ({
  workflow: whatsappDelivery.name,
  runKey: `whatsapp-delivery:${deliveryId}`,
  step: "await-receipt",
});

export const engine = createWorkflowEngine({
  service: "notifications",
  orm: getOrm,
  workflows: [whatsappDelivery as never],
  // Topics a step (or any notifications transaction) may stage in the outbox.
  publish: async (topic, payload) => {
    if (topic === "delivery-updated")
      await deliveryUpdated.publish(payload as unknown as DeliveryUpdatedV1);
    else if (topic === "inbound-keyword")
      await inboundKeyword.publish(payload as unknown as InboundKeywordV1);
    else throw new Error(`notifications has no outbox topic "${topic}"`);
  },
  ...workflowLogging("notifications"),
});

/** Start the receipt wait inside the transaction that recorded the `sent` (dispatchDue). */
export async function startWhatsAppWait(
  em: EntityManager,
  tenantId: string,
  input: WhatsAppDeliveryInput,
): Promise<string> {
  const r = await engine.start(whatsappDelivery, {
    tenantId,
    actor: { userId: null, name: "Notifications" },
    input,
    key: receiptRef(input.deliveryId).runKey,
    em,
  });
  return r.runId;
}

onWhatsAppSent({
  start: (em, tenantId, input) => startWhatsAppWait(em, tenantId, input),
  kick: (tenantId, runIds) => engine.kick(tenantId, runIds),
});
