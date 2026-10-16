import {
  createAsyncStep,
  createStep,
  createWorkflowEngine,
  defineWorkflow,
  StepResponse,
  type Json,
} from "@academorix/workflows";

import { workflowLogging } from "../../lib/workflows";
import { InvoiceRow, PlanRow } from "./entities";
import { invoiceIssuedForRegistration, type InvoiceIssuedForRegistrationV1 } from "./events";
import { startMembershipCore } from "./internal";
import { resolveIssuer } from "./issuer";
import { invoicePayments } from "./ledger";
import { systemActor } from "./op";
import { getOrm } from "./orm";

/*
 * commerce's durable workflows (@academorix/workflows, backlog 14.15 adopter 3).
 *
 *   registration-billing   people.athlete-registered with a chosen plan →
 *                            start-membership     the membership + its first invoice (writeOp,
 *                                                 deduped on the event's dedupeKey; retried)
 *                            announce-invoice     `invoice-issued-for-registration` through the
 *                                                 workflow outbox (published after commit)
 *                            await-payment        waits for that invoice: `invoice-changed paid`
 *                                                 completes it; `voided` fails it
 *
 * The run is the registration's billing record in Settings → Background processes: a plan that no
 * longer exists, a failing issuer, an invoice that was voided all show there. What a voided or
 * long-unpaid registration invoice should undo (the membership, the place) is an academy policy
 * that has not been decided, so no compensation is defined (REMAINING-TASKS 14.15 → Remaining).
 * Inputs are ids, dates and the source — never a name or a date of birth.
 */

export interface RegistrationBillingInput {
  /** people's `athlete-registered` dedupeKey (stable per athlete + enrolment). */
  dedupeKey: string;
  athleteId: string;
  scopePath: string;
  planId: string;
  payerUserId: string;
  startsOn: string;
  source: "create" | "import" | "registration" | "offer";
  sourceId: string | null;
}

interface FirstInvoice {
  membershipId: string;
  invoiceId: string;
  number: string;
  status: string;
  amountDueMinor: number;
  currency: string;
  dueOn: string;
}

const startMembership = createStep(
  "start-membership",
  async (i: RegistrationBillingInput, ctx) => {
    const actor = systemActor(ctx.run.tenantId, "Registration");
    const plan = await ctx.tx.findOne(PlanRow, { id: i.planId as never });
    if (!plan) return StepResponse.permanentFailure("the membership plan no longer exists");
    const issuer = await resolveIssuer(actor, { path: i.scopePath }, plan.currency);
    // Its own writeOp transaction (ledger + idempotency + audit), deduped on the sourceKey: a retry
    // after a crash finds the membership it already started.
    const m = await startMembershipCore(actor, {
      athleteId: i.athleteId,
      payerUserId: i.payerUserId,
      scopeId: issuer.scopeId,
      planId: plan.id,
      planName: plan.name,
      priceMinor: plan.priceMinor,
      cadence: plan.cadence as "monthly",
      startsOn: i.startsOn,
      sourceKey: i.dedupeKey,
    });
    const inv = await ctx.tx.findOne(
      InvoiceRow,
      { membershipId: m.id as never },
      { orderBy: { createdAt: "asc" }, filters: { scope: false } },
    );
    if (!inv) return StepResponse.permanentFailure("the membership has no first invoice");
    const paid = (await invoicePayments(ctx.tx, inv.id)).total;
    const out: FirstInvoice = {
      membershipId: m.id,
      invoiceId: inv.id as string,
      number: inv.number,
      status: inv.status,
      amountDueMinor: Math.max(0, inv.totalMinor - paid),
      currency: inv.currency,
      dueOn: String(inv.dueOn).slice(0, 10),
    };
    return out;
  },
  null,
  { maxRetries: 5, retryInterval: "30s" },
);

const announceInvoice = createStep(
  "announce-invoice",
  async (i: { input: RegistrationBillingInput; invoice: FirstInvoice }, ctx) => {
    const msg: InvoiceIssuedForRegistrationV1 = {
      version: 1,
      dedupeKey: `registration-invoice:${i.input.dedupeKey}`,
      tenantId: ctx.run.tenantId,
      athleteId: i.input.athleteId,
      source: i.input.source,
      sourceId: i.input.sourceId,
      membershipId: i.invoice.membershipId,
      invoiceId: i.invoice.invoiceId,
      number: i.invoice.number,
      status: i.invoice.status,
      amountDue: { amountMinor: i.invoice.amountDueMinor, currency: i.invoice.currency },
      dueOn: i.invoice.dueOn,
      payPath: `/pay/${i.invoice.invoiceId}`,
      occurredAt: ctx.now.toISOString(),
    };
    await ctx.emit("invoice-issued-for-registration", msg as unknown as Json);
    return { invoiceId: i.invoice.invoiceId };
  },
);

/**
 * Completed with `{ paidAt }` by the `invoice-changed paid` subscriber; failed on `voided`. An
 * invoice already settled (or voided) when the step begins answers at once — so a payment that
 * landed between the invoice and this step is never missed.
 */
const awaitPayment = createAsyncStep<{ paidAt: string }>()(
  "await-payment",
  async (i: { invoiceId: string }, ctx) => {
    const inv = await ctx.tx.findOne(
      InvoiceRow,
      { id: i.invoiceId as never },
      { filters: { scope: false } },
    );
    if (!inv) return StepResponse.permanentFailure("the invoice no longer exists");
    if (inv.status === "void")
      return StepResponse.permanentFailure(`invoice ${inv.number} was voided`);
    if (inv.status === "paid")
      return StepResponse.completed<{ paidAt: string }, { invoiceId: string }>(
        { paidAt: (inv.updatedAt ?? ctx.now).toISOString() },
        { invoiceId: i.invoiceId },
      );
    return { invoiceId: i.invoiceId };
  },
);

export const registrationBilling = defineWorkflow<RegistrationBillingInput>(
  "registration-billing",
  {
    title: "Registration billing",
    facts: (i) => ({
      athlete: i.athleteId,
      plan: i.planId,
      source: i.source,
      registration: i.sourceId,
    }),
  },
)
  .step(startMembership, ({ input }) => input)
  .step(announceInvoice, (acc) => ({ input: acc.input, invoice: acc["start-membership"] }))
  // Nothing to wait for when the first invoice is already settled (a free plan, a credit).
  .when(
    (acc) =>
      acc["start-membership"].amountDueMinor > 0 && acc["start-membership"].status !== "paid",
    (b) => b.step(awaitPayment, (acc) => ({ invoiceId: acc["start-membership"].invoiceId })),
  )
  .returns((acc) => ({
    membershipId: acc["start-membership"].membershipId,
    invoiceId: acc["start-membership"].invoiceId,
    paidAt: acc["await-payment"]?.paidAt ?? null,
  }));

export const engine = createWorkflowEngine({
  service: "commerce",
  orm: getOrm,
  workflows: [registrationBilling],
  publish: async (topic, payload) => {
    if (topic === "invoice-issued-for-registration")
      await invoiceIssuedForRegistration.publish(
        payload as unknown as InvoiceIssuedForRegistrationV1,
      );
    else throw new Error(`commerce has no outbox topic "${topic}"`);
  },
  ...workflowLogging("commerce"),
});

/** The run waiting for `invoiceId`'s payment, found from its first step's output. */
export async function runsAwaitingInvoice(tenantId: string, invoiceId: string): Promise<string[]> {
  return engine.findOpenRuns(tenantId, registrationBilling.name, "start-membership", { invoiceId });
}
