import {
  createEngine,
  createStep,
  createWorkflow,
  postgresStore,
  stepKey,
  StepResponse,
  type Engine,
} from "@academorix/workflows";
import { LockMode } from "@mikro-orm/core";
import type { EntityManager } from "@mikro-orm/postgresql";
import { warn } from "encore.dev/log";

import type { SendOutcome } from "./channels.service";
import { recipientErased } from "./contact-members.service";
import {
  DeliveryRow,
  NotificationRow,
  type DeliveryE,
  type NotificationE,
} from "../../../database/entities/entities";
import { workflowTick } from "../../../infra/topics";
import { getOrm } from "../../../database/orm";

/*
 * Durable workflows in notifications (BL 14.15 adopter 1, the reference): the WhatsApp → SMS →
 * email fallback (13.2) as a `message-fallback` run per transactional WhatsApp delivery.
 *
 *   1. `whatsapp-delivered` (async, 10 min): parked until Meta's status webhook completes it —
 *      `{ delivered: true }` on delivered / read, `{ delivered: false, reason }` on failed.
 *      No receipt within 10 minutes times out, and the run moves on (continueOnPermanentFailure).
 *   2. `fallback` (only when not delivered): re-reads the delivery and, if it is still a
 *      WhatsApp send that Meta reported `failed`, runs the academy's fallback order (SMS, then
 *      email) in the run's own transaction. The first hop that sends ends the chain. Launch
 *      batch G: a send with no receipt (still `sent` after the 10 minutes) does not fall back,
 *      so no paid SMS / email goes out on a timeout alone — only on an explicit failure, as
 *      before the workflow. A failure that arrives after the run ended gets a late run of its
 *      own (`receiptArrived`).
 *
 * The run starts in the same transaction that recorded the WhatsApp send (`startFallbackIn`),
 * so a crash can't lose it; the run id is `msg-fallback:<deliveryId>`, so a replay never starts
 * two. Ticks come from the `notifications-workflow-tick` topic (a poke after a start / webhook)
 * and the one-minute `notifications-workflows` cron (timers, the 10-minute timeouts, retries,
 * crashed-worker leases); both live in jobs.ts. Marketing never falls back (consent per channel).
 */

export interface FallbackInput {
  deliveryId: string;
}

export interface DeliveryReceipt {
  delivered: boolean;
  /** The provider's failure code (`whatsapp:131026`) when not delivered. */
  reason?: string | null;
}

export const DELIVERY_WAIT = "whatsapp-delivered" as const;

type FallbackHops = (
  em: EntityManager,
  tenantId: string,
  dl: DeliveryE,
  n: NotificationE,
  now: Date,
  reason: string,
) => Promise<SendOutcome>;

let hops: FallbackHops | null = null;
let afterHop: ((em: EntityManager) => () => Promise<void>) | null = null;

/**
 * core.ts hands its hop runner (`fallbackAfterAsyncFailure`) over at load (no import cycle), with
 * the taker of the work a hop hands on until its transaction is over (`takeAfterSend`, ACA-2272).
 */
export function registerFallbackHops(
  run: FallbackHops,
  takeAfter?: (em: EntityManager) => () => Promise<void>,
) {
  hops = run;
  afterHop = takeAfter ?? null;
}
export const NO_RECEIPT = "whatsapp:no delivery receipt within 10 minutes";

const awaitReceipt = createStep<typeof DELIVERY_WAIT, FallbackInput, DeliveryReceipt | null>(
  DELIVERY_WAIT,
  async (input, ctx) => {
    const dl = await ctx.tx.findOne(DeliveryRow, { id: input.deliveryId as never });
    // A receipt that beat this step (delivered, read or failed) or a row that already moved
    // on: nothing to wait for — the fallback step reads the row and decides.
    if (!dl || dl.channel !== "whatsapp" || dl.status !== "sent") return StepResponse.skip();
    return new StepResponse(null);
  },
  undefined,
  { async: true, timeout: "10m", continueOnPermanentFailure: true },
);

interface FallbackOutcome {
  channel: string;
  status: string;
}

const smsThenEmail = createStep<
  "fallback",
  FallbackInput & { reason: string | null },
  FallbackOutcome
>(
  "fallback",
  async (input, ctx) => {
    const em = ctx.tx;
    const tenantId = ctx.run.tenantID;
    if (!tenantId) return StepResponse.permanentFailure("message-fallback runs in an academy");
    // Locked, as the dispatcher's send is (ACA-2211): a member erasure waits for this hop.
    const dl = await em.findOne(
      DeliveryRow,
      { id: input.deliveryId as never },
      { lockMode: LockMode.PESSIMISTIC_WRITE },
    );
    // Only a WhatsApp send Meta reported `failed` falls back (delivered / read / bounced /
    // already moved on are left as they are). Launch batch G: one still `sent` had no receipt
    // within 10 minutes; a timeout alone never starts a paid SMS / email send.
    if (!dl || dl.channel !== "whatsapp" || dl.status !== "failed") return StepResponse.skip();
    // An erased member is never texted or emailed again (ACA-2211).
    if (await recipientErased(em, dl.recipientUserId)) return StepResponse.skip();
    const note = await em.findOne(NotificationRow, { id: dl.notificationId as never });
    if (!note || note.category === "marketing") return StepResponse.skip();
    const reason = input.reason ?? dl.lastError ?? NO_RECEIPT;
    // The webhook already logged the provider failure: the chain logs it again tagged with its
    // channel ("whatsapp: …"), so drop the untagged line rather than show it twice.
    const last = dl.attempts.at(-1);
    if (last?.status === "failed" && last.error === dl.lastError)
      dl.attempts = dl.attempts.slice(0, -1);
    if (!hops) throw new Error("the fallback hop runner is not loaded yet"); // retried
    const out = await hops(em, tenantId, dl, note, new Date(), reason);
    await em.flush();
    // ACA-2272: a notice a hop handed on (an SMS provider paused) is made outside this step, never
    // awaited inside its transaction; it reports its own failure.
    if (afterHop) void afterHop(em)();
    return new StepResponse({ channel: dl.channel, status: out.status });
  },
  undefined,
  // Each hop is idempotent at its provider (the delivery id is the SMS / email key).
  { maxRetries: 3, retryInterval: "1m" },
);

export const messageFallback = createWorkflow<FallbackInput>("message-fallback")
  .step(awaitReceipt, ({ input }) => input)
  .step(
    smsThenEmail,
    (acc) => ({
      deliveryId: acc.input.deliveryId,
      reason: acc[DELIVERY_WAIT]?.reason ?? null,
    }),
    { when: (acc) => acc[DELIVERY_WAIT]?.delivered !== true },
  )
  .returns((acc) => ({ fellBackTo: acc.fallback?.channel ?? null }));

let engineP: Promise<Engine> | null = null;

/** This service's engine (its own database; no outbox topics: the fallback emits nothing). */
export function workflows(): Promise<Engine> {
  engineP ??= getOrm().then((orm) =>
    createEngine({
      store: postgresStore(orm),
      workflows: [messageFallback],
      publish: async (topic) => {
        throw new Error(`notifications workflows publish no topic "${topic}"`);
      },
      poke: async () => {
        await workflowTick.publish({ version: 1, at: new Date().toISOString() });
      },
    }),
  );
  return engineP;
}

export const fallbackRunId = (deliveryId: string) => `msg-fallback:${deliveryId}`;

/**
 * Inside the transaction that recorded a transactional WhatsApp send as `sent`: start its
 * fallback run (idempotent per delivery). Call `driveFallbacks()` after the commit.
 */
export async function startFallbackIn(em: EntityManager, tenantId: string, deliveryId: string) {
  const engine = await workflows();
  await engine.startIn(
    em,
    messageFallback,
    { deliveryId },
    { tenantID: tenantId, actor: "system", runId: fallbackRunId(deliveryId) },
  );
}

/**
 * After the commit that started them: run the new fallback runs' first step in this request
 * (it parks on the receipt), so the 10-minute wait counts from the send. A failure leaves the
 * work to a poke / the cron. Never throws.
 */
export async function driveFallbacks(deliveryIds: readonly string[]): Promise<void> {
  try {
    const engine = await workflows();
    for (const id of deliveryIds) await engine.drive(fallbackRunId(id), 5);
  } catch (e) {
    warn("fallback runs left to the workflow tick", {
      error: e instanceof Error ? e.message.slice(0, 120) : "error",
    });
    await (await workflows()).poke();
  }
}

/**
 * Meta's status webhook, after its own transaction committed: hand the receipt to the run.
 * A receipt that arrived before the run parked (or a delivery sent before this workflow
 * existed) starts / leaves the run to read the delivery row instead — it was updated already.
 * A failure is driven to its end here (SMS, then email), as the hand-rolled chain was.
 */
export async function receiptArrived(
  tenantId: string,
  deliveryId: string,
  receipt: DeliveryReceipt,
): Promise<void> {
  try {
    const engine = await workflows();
    const runId = fallbackRunId(deliveryId);
    const completed = await engine.completeStep(stepKey(runId, DELIVERY_WAIT), receipt);
    if (receipt.delivered) return; // the run ends on its own (the fallback step is skipped)
    if (!completed) {
      const started = await engine.start(
        messageFallback,
        { deliveryId },
        { tenantID: tenantId, actor: "system", runId },
      );
      // The run already ended (its 10-minute wait timed out, which no longer falls back): this
      // explicit failure gets a late run of its own, which reads the `failed` row and falls back.
      if (!started.created && started.state === "done") {
        const late = `${runId}:late`;
        await engine.start(
          messageFallback,
          { deliveryId },
          { tenantID: tenantId, actor: "system", runId: late },
        );
        await engine.drive(late);
        return;
      }
    }
    // Not delivered: fall back now, in this webhook, rather than at the next tick.
    await engine.drive(runId);
  } catch (e) {
    // A run still in flight reads the `failed` row at its fallback step; log the code only.
    warn("whatsapp receipt not handed to its fallback run", {
      error: e instanceof Error ? e.message.slice(0, 120) : "error",
    });
  }
}
