import { ERROR_CODE_FIELD } from "@academorix/domain";
import { withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { commerce } from "~encore/clients";

import { authAs, grant, idem } from "../../../../lib/testing";
import { getOrm } from "../database/orm";
import { makeWorld, type World } from "./test-world";

/*
 * N6-7: refund the way it was paid (`POST /commerce/admin/refunds/as-paid`). A full or partial
 * refund goes back the way it was paid; never more than paid less earlier refunds; a split payment
 * no single way can take is refused with the ways allowed instead; another academy, a caller
 * without `refunds.request` and a caller outside the record's scope are refused before any write;
 * a replayed Idempotency-Key answers the same refund once. Needs the Encore test environment.
 */

let W: World;
let other: World;
let kit: string;

beforeAll(async () => {
  W = await makeWorld("rfasp");
  other = await makeWorld("rfaso");
  kit = (
    await commerce.upsertProduct(
      {
        idempotencyKey: idem(),
        kind: "kit",
        name: "Training top",
        description: "Top",
        priceMinor: 20_000,
        currency: "AED",
        returnWindowDays: 30,
        variants: [],
        sessions: null,
        active: true,
      },
      { authData: W.owner },
    )
  ).id;
});

/** A kit order in Dubai, paid at the desk in cash. */
async function paidInCash(): Promise<string> {
  const o = await commerce.createOrderEndpoint(
    {
      idempotencyKey: idem(),
      payerUserId: W.family.userID,
      scopeId: W.dubai.id,
      lines: [{ productId: kit, quantity: 1 }],
      submit: true,
    },
    { authData: W.owner },
  );
  await commerce.recordDeskPayment(
    { idempotencyKey: idem(), id: o.id, method: "cash", reference: "RCPT-ASP" },
    { authData: W.frontDesk },
  );
  return o.id;
}

const route = (orderId: string, authData = W.finance) =>
  commerce.refundRouteAsPaidEndpoint({ orderId }, { authData });

const asPaid = (
  orderId: string,
  amountMinor: number | null,
  authData = W.finance,
  idempotencyKey = idem(),
) =>
  commerce.refundAsPaid(
    { idempotencyKey, orderId, amountMinor, reason: "goodwill", note: "As paid" },
    { authData },
  );

const asPaidPair = (orderId: string, invoiceId: string, amountMinor: number | null) =>
  commerce.refundAsPaid(
    { idempotencyKey: idem(), orderId, invoiceId, amountMinor, reason: "goodwill", note: "Pair" },
    { authData: W.finance },
  );

/** The stable code of a refusal. */
function codeOf(e: unknown): string | undefined {
  const fields = (e as { details?: { fields?: { field: string; message: string }[] } }).details
    ?.fields;
  return fields?.find((f) => f.field === ERROR_CODE_FIELD)?.message;
}

async function refusal(p: Promise<unknown>) {
  try {
    await p;
  } catch (e) {
    return {
      code: (e as { code?: string }).code,
      stable: codeOf(e),
      message: (e as Error).message,
      details: (e as { details?: Record<string, unknown> }).details ?? {},
    };
  }
  throw new Error("expected a refusal");
}

async function refundCount(orderId: string): Promise<number> {
  return (await commerce.adminRefunds({}, { authData: W.finance })).refunds.filter(
    (r) => r.orderId === orderId,
  ).length;
}

describe("a refund the way it was paid (N6-7)", () => {
  it("a full refund goes back the way it was paid (cash), and nothing is left", async () => {
    const orderId = await paidInCash();
    const before = await route(orderId);
    expect(before.refundable.amountMinor).toBeGreaterThan(0);
    expect(before.ways).toEqual([{ destination: "cash", left: before.refundable }]);
    expect(before.fullRefund).toMatchObject({ destination: "cash", problem: null });

    const r = await asPaid(orderId, null);
    expect(r).toMatchObject({ destination: "cash", status: "processed" });
    expect(r.amount).toEqual(before.refundable);
    const after = await route(orderId);
    expect(after.refundable.amountMinor).toBe(0);
    expect(after.ways).toEqual([]);
    // Nothing left: a second full refund says so, not "enter a positive amount".
    expect(after.fullRefund).toMatchObject({
      destination: null,
      problem: "Nothing left to refund",
    });
    expect(await refusal(asPaid(orderId, null))).toMatchObject({
      code: "failed_precondition",
      details: { reason: "nothing_to_refund" },
    });
    expect(await refundCount(orderId)).toBe(1);
  });

  it("an order and an invoice that do not belong together are refused, and nothing is written", async () => {
    // B: paid in cash and fully refunded. A: a draft order with no invoice yet.
    const paidId = await paidInCash();
    await asPaid(paidId, null);
    const paidInvoiceId = (await commerce.adminRefunds({}, { authData: W.finance })).refunds.find(
      (r) => r.orderId === paidId,
    )!.invoiceId!;
    const draft = await commerce.createOrderEndpoint(
      {
        idempotencyKey: idem(),
        payerUserId: W.family.userID,
        scopeId: W.dubai.id,
        lines: [{ productId: kit, quantity: 1 }],
        submit: false,
      },
      { authData: W.owner },
    );
    expect(draft.invoiceId).toBeNull();
    // A draft order never borrows another record's invoice (no wallet credit nobody paid for).
    expect(await refusal(asPaidPair(draft.id, paidInvoiceId, null))).toMatchObject({
      code: "not_found",
    });
    expect(await refusal(asPaidPair(draft.id, paidInvoiceId, 1_000))).toMatchObject({
      code: "not_found",
    });
    expect(
      await refusal(
        commerce.refundRouteAsPaidEndpoint(
          { orderId: draft.id, invoiceId: paidInvoiceId },
          { authData: W.finance },
        ),
      ),
    ).toMatchObject({ code: "not_found" });
    // A paid order with another order's invoice is refused the same way.
    const otherPaid = await paidInCash();
    expect(await refusal(asPaidPair(otherPaid, paidInvoiceId, 1_000))).toMatchObject({
      code: "not_found",
    });
    expect(await refundCount(draft.id)).toBe(0);
    expect(await refundCount(otherPaid)).toBe(0);
    expect(await refundCount(paidId)).toBe(1);
  });

  it("a partial refund goes back the way it was paid, for that amount only", async () => {
    const orderId = await paidInCash();
    const { refundable } = await route(orderId);
    const r = await asPaid(orderId, 5_000);
    expect(r).toMatchObject({ destination: "cash", status: "processed" });
    expect(r.amount.amountMinor).toBe(5_000);
    expect((await route(orderId)).refundable.amountMinor).toBe(refundable.amountMinor - 5_000);
  });

  it("refuses more than was paid, and says how much is still refundable", async () => {
    const orderId = await paidInCash();
    const { refundable } = await route(orderId);
    const x = await refusal(asPaid(orderId, refundable.amountMinor + 1));
    expect(x).toMatchObject({
      code: "failed_precondition",
      stable: "commerce_refund_as_paid_refused",
    });
    expect(x.details).toMatchObject({ code: "refund_as_paid_refused", reason: "over_refundable" });
    expect(x.message).toMatch(/still refundable/);
    expect(await refundCount(orderId)).toBe(0);
  });

  it("refuses an amount that is not a positive whole number of minor units", async () => {
    const orderId = await paidInCash();
    for (const bad of [0, -100, 10.5])
      expect(await refusal(asPaid(orderId, bad))).toMatchObject({
        code: "invalid_argument",
        stable: "commerce_refund_amount_must_be_positive_minor_units",
      });
    expect(await refundCount(orderId)).toBe(0);
  });

  it("a second refund is capped by the first", async () => {
    const orderId = await paidInCash();
    const { refundable } = await route(orderId);
    await asPaid(orderId, 5_000);
    const rest = refundable.amountMinor - 5_000;
    expect(await refusal(asPaid(orderId, rest + 1))).toMatchObject({
      code: "failed_precondition",
      details: { reason: "over_refundable" },
    });
    expect((await asPaid(orderId, rest)).amount.amountMinor).toBe(rest);
    expect(await refusal(asPaid(orderId, 1))).toMatchObject({
      code: "failed_precondition",
      details: { reason: "nothing_to_refund" },
    });
    expect(await refundCount(orderId)).toBe(2);
  });

  it("a split payment no single way can take is refused with the ways allowed instead", async () => {
    // A one-off invoice is placed by the athlete's membership (the world's athlete is not in
    // people), as in billing.test.ts.
    const plan = await commerce.upsertPlan(
      {
        idempotencyKey: idem(),
        name: "As-paid squad",
        cadence: "monthly",
        priceMinor: 45_000,
        currency: "AED",
        teamId: null,
        description: "As-paid squad",
        active: true,
      },
      { authData: W.owner },
    );
    await commerce.startMembership(
      {
        athleteId: W.athleteId,
        payerUserId: W.family.userID,
        scopeId: W.dubai.id,
        planId: plan.id,
        planName: "As-paid squad",
        priceMinor: 45_000,
        cadence: "monthly",
        startsOn: new Date().toISOString().slice(0, 10),
        sourceKey: `asp-${idem()}`,
      },
      { authData: W.owner },
    );
    const due = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
    const inv = await commerce.issueOneOffInvoice(
      {
        idempotencyKey: idem(),
        athleteId: W.athleteId,
        description: "Tournament entry",
        amountMinor: 20_000,
        dueOn: due,
      },
      { authData: W.finance },
    );
    const total = inv.total.amountMinor;
    const half = Math.floor(total / 2);
    await commerce.recordInvoicePayment(
      {
        id: inv.id,
        idempotencyKey: idem(),
        method: "transfer",
        amountMinor: half,
        reference: "T1",
      },
      { authData: W.finance },
    );
    await commerce.recordInvoicePayment(
      {
        id: inv.id,
        idempotencyKey: idem(),
        method: "cash",
        amountMinor: total - half,
        reference: "C1",
      },
      { authData: W.finance },
    );
    const full = await commerce.refundRouteAsPaidEndpoint(
      { invoiceId: inv.id },
      { authData: W.finance },
    );
    expect(full.fullRefund.destination).toBeNull();
    expect(full.fullRefund.problem).toMatch(/wallet credit/);
    const x = await refusal(
      commerce.refundAsPaid(
        { idempotencyKey: idem(), invoiceId: inv.id, reason: "billing_error", note: "" },
        { authData: W.finance },
      ),
    );
    expect(x).toMatchObject({
      code: "failed_precondition",
      stable: "commerce_refund_as_paid_refused",
      details: { reason: "no_single_way" },
    });
    expect(x.message).toMatch(/by bank transfer/);
    expect(x.message).toMatch(/in cash/);
    const alternatives = (x.details as { alternatives: { destination: string }[] }).alternatives;
    expect(alternatives.map((a) => a.destination).sort()).toEqual(
      ["bank_transfer", "cash", "wallet"].sort(),
    );
    // A part one way can take goes back that way.
    const part = await commerce.refundAsPaid(
      {
        idempotencyKey: idem(),
        invoiceId: inv.id,
        amountMinor: 1_000,
        reason: "goodwill",
        note: "",
      },
      { authData: W.finance },
    );
    expect(part.destination).toBe("cash");
  });

  it("another academy's order is not found, and nothing is refunded", async () => {
    const orderId = await paidInCash();
    expect(await refusal(asPaid(orderId, 1_000, other.finance))).toMatchObject({
      code: "not_found",
    });
    expect(await refusal(route(orderId, other.finance))).toMatchObject({ code: "not_found" });
    expect(await refundCount(orderId)).toBe(0);
  });

  it("a caller without refunds.request is refused; a grant on another branch does not reach it", async () => {
    const orderId = await paidInCash();
    expect(await refusal(asPaid(orderId, 1_000, W.family))).toMatchObject({
      code: "permission_denied",
    });
    expect(await refusal(route(orderId, W.family))).toMatchObject({ code: "permission_denied" });
    const riyadhFinance = authAs({
      tenantID: W.tenantId,
      grants: [grant("finance", W.riyadh.path)],
      name: "Rami Riyadh",
    });
    expect(await refusal(asPaid(orderId, 1_000, riyadhFinance))).toMatchObject({
      code: "not_found",
    });
    expect(await refundCount(orderId)).toBe(0);
  });

  it("a replayed Idempotency-Key answers the same refund once; a different body or caller is refused", async () => {
    const orderId = await paidInCash();
    const { refundable } = await route(orderId);
    const key = idem();
    const first = await asPaid(orderId, 2_000, W.finance, key);
    const again = await asPaid(orderId, 2_000, W.finance, key);
    expect(again.id).toBe(first.id);
    expect(again.amount).toEqual(first.amount);
    expect(await refundCount(orderId)).toBe(1);
    expect((await route(orderId)).refundable.amountMinor).toBe(refundable.amountMinor - 2_000);
    // The same key for another amount is a different request.
    expect(await refusal(asPaid(orderId, 3_000, W.finance, key))).toMatchObject({
      code: "failed_precondition",
    });
    // A caller without the permission is refused before the key is looked at.
    expect(await refusal(asPaid(orderId, 2_000, W.family, key))).toMatchObject({
      code: "permission_denied",
    });
    // So is a finance grant on another branch: the scope is checked before the key, so the
    // answer is not_found, never the idempotency refusal or the first caller's refund.
    const riyadhFinance = authAs({
      tenantID: W.tenantId,
      grants: [grant("finance", W.riyadh.path)],
      name: "Rami Riyadh",
    });
    expect(await refusal(asPaid(orderId, 2_000, riyadhFinance, key))).toMatchObject({
      code: "not_found",
    });
    expect(await refundCount(orderId)).toBe(1);
  });

  it("the audit row names the route, the amount and the way, and no card or bank details", async () => {
    const orderId = await paidInCash();
    const r = await asPaid(orderId, 1_500);
    const rows = await withTenant(await getOrm(), W.owner, (em) =>
      em.execute<{ payload: { action: string; changes: { field: string; after: unknown }[] } }[]>(
        `SELECT payload FROM event_outbox WHERE topic = 'audit-recorded' AND payload->'target'->>'id' = ?`,
        [r.id],
      ),
    );
    const issued = rows.map((x) => x.payload).find((p) => p.action === "refund.issued");
    expect(issued).toBeDefined();
    const fields = Object.fromEntries(issued!.changes.map((c) => [c.field, c.after]));
    expect(fields).toMatchObject({ route: "as_paid", amountMinor: 1_500, destination: "cash" });
    expect(JSON.stringify(issued)).not.toMatch(/iban|last4|cardNumber|accountNumber|RCPT-ASP/i);
  });
});
