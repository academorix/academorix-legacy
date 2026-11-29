import { withTenant } from "@academorix/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { commerce, settings } from "~encore/clients";

import { idem } from "../../../../lib/testing";
import { fakeStripe } from "./fake-stripe";
import { getOrm } from "../database/orm";
import { makeWorld, type World } from "./test-world";

/*
 * Audit 1, B1: the daily autopay / dunning run. One transaction per invoice, our payment-intent
 * row committed before the provider is called, a card error a recorded failed attempt, one
 * provider idempotency key per invoice attempt, autopay off by default.
 * Needs the Encore test environment (Postgres); the provider is the recording fake, never Stripe.
 */

let W: World;
let kit: string;
const stripe = fakeStripe();
afterAll(() => stripe.restore());

async function sql<T>(q: string, params: unknown[] = []): Promise<T[]> {
  return withTenant(await getOrm(), W.owner, (em) => em.execute<T[]>(q, params));
}

async function familyWithAutopayCard(who: World["family"], ref: string) {
  const pm = await commerce.addPaymentMethod(
    {
      idempotencyKey: idem(),
      provider: "stripe",
      brand: "visa",
      last4: "4242",
      expMonth: 12,
      expYear: 2034,
      providerRef: ref,
      makeDefault: true,
    },
    { authData: who },
  );
  await commerce.setAutopay(
    { idempotencyKey: idem(), id: pm.id, enabled: true },
    { authData: who },
  );
}

async function overdueOrder(who: World["family"]) {
  return commerce.createOrderEndpoint(
    {
      idempotencyKey: idem(),
      payerUserId: who.userID,
      scopeId: W.dubai.id,
      lines: [{ productId: kit, quantity: 1 }],
      submit: true,
    },
    { authData: W.owner },
  );
}

const plusDays = (d: string, n: number) =>
  new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

beforeAll(async () => {
  W = await makeWorld("autop");
  kit = (
    await commerce.upsertProduct(
      {
        idempotencyKey: idem(),
        kind: "kit",
        name: "Home kit",
        description: "Shirt + shorts",
        priceMinor: 18_000,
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

describe("autopay is off until an academy or operator turns it on", () => {
  it("a family cannot switch autopay on while the academy setting is at its default", async () => {
    const pm = await commerce.addPaymentMethod(
      {
        idempotencyKey: idem(),
        provider: "stripe",
        brand: "visa",
        last4: "1111",
        expMonth: 12,
        expYear: 2034,
        providerRef: "pm_test_default_off",
        makeDefault: true,
      },
      { authData: W.family },
    );
    await expect(
      commerce.setAutopay(
        { idempotencyKey: idem(), id: pm.id, enabled: true },
        { authData: W.family },
      ),
    ).rejects.toMatchObject({ code: "failed_precondition" });
  });
});

describe("the daily run (autopay on)", () => {
  beforeAll(async () => {
    await settings.putValue(
      { idempotencyKey: idem(), scope: "tenant", key: "payments.autopay.allowed", value: true },
      { authData: W.owner },
    );
    await familyWithAutopayCard(W.family, "pm_test_run_a");
    await familyWithAutopayCard(W.family2, "pm_test_run_b");
  });

  it("a declined card is a recorded failed attempt; the other family's charge, the steps and the reminders stand", async () => {
    const a = await overdueOrder(W.family);
    const b = await overdueOrder(W.family2);
    const day = plusDays(a.invoice!.dueOn, 1);
    stripe.failNext("card_declined", { method: "createPaymentIntent" });
    const r = await commerce.runDunning({ day, tenantIds: [W.tenantId] });
    expect(r.stepsTaken).toBeGreaterThanOrEqual(2);

    const rows = await sql<{ invoice_id: string; status: string }>(
      `SELECT i.number AS invoice_id, p.status FROM payment_intents p JOIN invoices i ON i.id = p.invoice_id
        WHERE i.number IN (?, ?) ORDER BY p.status`,
      [a.invoice!.number, b.invoice!.number],
    );
    // Both rows exist: the decline did not roll the other invoice's record back.
    expect(rows).toHaveLength(2);
    expect(rows.map((x) => x.status).sort()).toEqual(["failed", "processing"]);
    const steps = await sql<{ n: string }>(
      `SELECT count(*)::text AS n FROM dunning_steps d JOIN invoices i ON i.id = d.invoice_id
        WHERE i.number IN (?, ?)`,
      [a.invoice!.number, b.invoice!.number],
    );
    expect(Number(steps[0]!.n)).toBeGreaterThanOrEqual(2);
    const failed = await sql<{ n: string }>(
      `SELECT count(*)::text AS n FROM payment_attempts WHERE outcome = 'failed'`,
    );
    expect(Number(failed[0]!.n)).toBeGreaterThanOrEqual(1);
    // Both invoices were marked overdue by the same run.
    expect((await commerce.invoice({ id: a.invoiceId! }, { authData: W.family })).status).toBe(
      "overdue",
    );
    expect((await commerce.invoice({ id: b.invoiceId! }, { authData: W.family2 })).status).toBe(
      "overdue",
    );
  });

  it("one provider idempotency key per invoice attempt, off-session; a re-run never calls the provider again", async () => {
    const o = await overdueOrder(W.family);
    const day = plusDays(o.invoice!.dueOn, 1);
    await commerce.runDunning({ day, tenantIds: [W.tenantId] });
    const sent = stripe.calls("createPaymentIntent");
    const mine = sent.filter((c) => c.idempotencyKey.includes(o.invoiceId!));
    expect(mine).toHaveLength(1);
    expect(mine[0]!.idempotencyKey).toMatch(/:dunning:.+:1$/);
    expect(mine[0]!.offSession).toBe(true);
    expect(mine[0]!.metadata.payment_intent_id).toMatch(/^pit_/);
    const before = stripe.calls("createPaymentIntent").length;
    await commerce.runDunning({ day, tenantIds: [W.tenantId] });
    expect(stripe.calls("createPaymentIntent")).toHaveLength(before);
  });

  it("provider trouble (5xx / 429) is NOT a card decline: the row stays open, no failed attempt, the run goes on", async () => {
    const o = await overdueOrder(W.family2);
    const day = plusDays(o.invoice!.dueOn, 1);
    const failedBefore = Number(
      (
        await sql<{ n: string }>(
          `SELECT count(*)::text AS n FROM payment_attempts WHERE outcome = 'failed'`,
        )
      )[0]!.n,
    );
    stripe.failNext("rate_limit", { method: "createPaymentIntent" });
    const r = await commerce.runDunning({ day, tenantIds: [W.tenantId] });
    expect(r.stepsTaken).toBeGreaterThanOrEqual(1);
    const row = await sql<{ status: string }>(
      `SELECT p.status FROM payment_intents p JOIN invoices i ON i.id = p.invoice_id WHERE i.number = ?`,
      [o.invoice!.number],
    );
    expect(row).toEqual([{ status: "creating" }]);
    const failedAfter = Number(
      (
        await sql<{ n: string }>(
          `SELECT count(*)::text AS n FROM payment_attempts WHERE outcome = 'failed'`,
        )
      )[0]!.n,
    );
    expect(failedAfter).toBe(failedBefore);
  });

  it("a payer is not told 'declined' on provider trouble; the same request key retries safely", async () => {
    const o = await overdueOrder(W.family);
    const key = idem();
    const pay = () =>
      commerce.payWithSplit(
        { idempotencyKey: key, orderId: o.id, walletMinor: 0, paymentMethodId: null },
        { authData: W.family },
      );
    stripe.failNext("api_error", { method: "createPaymentIntent" });
    await expect(pay()).rejects.toMatchObject({
      code: "unavailable",
      message: expect.stringMatching(/couldn't confirm your payment/),
    });
    const open = await sql<{ status: string }>(
      `SELECT p.status FROM payment_intents p JOIN invoices i ON i.id = p.invoice_id WHERE i.number = ?`,
      [o.invoice!.number],
    );
    expect(open).toEqual([{ status: "creating" }]);
    const again = await pay();
    expect(again.paymentIntent?.providerRef).toMatch(/^pi_fake_/);
  });
});
