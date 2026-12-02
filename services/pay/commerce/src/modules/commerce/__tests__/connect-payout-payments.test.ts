/**
 * `GET /commerce/admin/connect/payouts/:payoutId/payments` against the database (ACA-683).
 *
 * The payout's PaymentIntent refs are matched to invoices with `provider_ref = ANY(?::text[])`.
 * They must go in as ONE Postgres array literal: a JavaScript array is spread by the driver into
 * `?, ?, …` and the query fails, so opening any payout that carried payments used to error. These
 * cases prove several refs, one ref and no refs at all through the real query. Stripe is the fake
 * provider; nothing here calls Stripe. Fake data only.
 */
import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { commerce } from "~encore/clients";

import { idem } from "../../../../../../platform/service-kit/testing";
import { getOrm } from "../../../database/orm";
import {
  fakeStripeState,
  type ConnectPayout,
  type PayoutTransaction,
} from "../services/stripe.service";
import { makeWorld, type World } from "../../../__tests__/test-world";

let A: World;
let account = "";
const tag = Math.random().toString(36).slice(2, 8);
const payoutId = (name: string) => `po_${tag}_${name}`;

/** Runs raw SQL inside academy A's tenant. */
const run = async <T>(sql: string, params: unknown[] = []) =>
  withTenant(await getOrm(), { tenantID: A.tenantId }, (em) => em.execute<T[]>(sql, params));

/** A paid invoice of academy A and the PaymentIntent (`pi_…`) that paid it. */
async function seedPaid(n: string): Promise<{ id: string; number: string; pi: string }> {
  const id = newPublicId("invoice");
  const number = `INV-${tag}-${n}`;
  const pi = `pi_${tag}_${n}`;
  const t = fromPublicId("tenant", A.tenantId);
  const payer = fromPublicId("user", newPublicId("user"));
  await run(
    `INSERT INTO invoices (id, tenant_id, scope_id, scope_path, number, payer_user_id, status, currency, lines, subtotal_minor, discount_minor, tax_minor, total_minor, rate_bps, issued_on, due_on, created_at, updated_at)
     VALUES (?::uuid, ?::uuid, ?::uuid, ?, ?, ?::uuid, 'paid', 'AED', '[]', 1000, 0, 50, 1050, 500, '2026-11-01', '2026-11-15', now(), now())`,
    [
      fromPublicId("invoice", id),
      t,
      fromPublicId("scope", newPublicId("scope")),
      A.rootPath,
      number,
      payer,
    ],
  );
  await run(
    `INSERT INTO payment_intents (id, tenant_id, invoice_id, payer_user_id, provider_ref, amount_minor, currency, status, payment_method_id, created_at, updated_at)
     VALUES (?::uuid, ?::uuid, ?::uuid, ?::uuid, ?, 1050, 'AED', 'succeeded', NULL, now(), now())`,
    [
      fromPublicId("paymentIntent", newPublicId("paymentIntent")),
      t,
      fromPublicId("invoice", id),
      payer,
      pi,
    ],
  );
  return { id, number, pi };
}

/** One movement inside a payout, in minor units. */
const tx = (
  id: string,
  paymentIntentRef: string | null,
  kind: PayoutTransaction["kind"] = "payment",
): PayoutTransaction => ({
  id: `txn_${tag}_${id}`,
  kind,
  grossMinor: kind === "payment" ? 1_050 : -30,
  feeMinor: kind === "payment" ? 30 : 0,
  netMinor: kind === "payment" ? 1_020 : -30,
  currency: "AED",
  createdAt: "2026-11-20T10:00:00.000Z",
  paymentIntentRef,
});

const po = (id: string): ConnectPayout => ({
  id,
  amountMinor: 3_060,
  currency: "AED",
  status: "paid",
  arrivalDate: "2026-11-22",
  createdAt: "2026-11-20T00:00:00.000Z",
  failureCode: null,
});

const open = (id: string) =>
  commerce.connectPayoutPayments({ payoutId: id }, { authData: A.finance });

describe("payout payments are matched to invoices through one array literal (ACA-683)", () => {
  beforeAll(async () => {
    A = await makeWorld("aca683");
    await commerce.startConnectOnboarding(
      {
        idempotencyKey: idem(),
        returnUrl: "https://app.academorix.test/finance/payouts?connect=done",
        refreshUrl: "https://app.academorix.test/finance/payouts?connect=retry",
      },
      { authData: A.owner },
    );
    const rows = await run<{ account_ref: string }>(`SELECT account_ref FROM connect_accounts`);
    account = rows[0]!.account_ref;
    fakeStripeState.payouts.set(
      account,
      ["three", "one", "empty", "nopi"].map((n) => po(payoutId(n))),
    );
  });

  afterAll(() => {
    fakeStripeState.payouts.delete(account);
    for (const n of ["three", "one", "empty", "nopi"])
      fakeStripeState.payoutTransactions.delete(payoutId(n));
  });

  it("a payout of three payments maps each payment to its own invoice", async () => {
    const paid = [await seedPaid("a"), await seedPaid("b"), await seedPaid("c")];
    fakeStripeState.payoutTransactions.set(payoutId("three"), [
      ...paid.map((p, i) => tx(`p${i}`, p.pi)),
      tx("fee", null, "fee"),
    ]);
    const r = await open(payoutId("three"));
    expect(r).toMatchObject({
      count: 4,
      paymentCount: 3,
      netMinor: 3 * 1_020 - 30,
      hasMore: false,
    });
    const payments = r.payments.filter((p) => p.kind === "payment");
    expect(payments).toHaveLength(3);
    expect(payments.map((p) => p.invoice)).toEqual(
      paid.map((p) => ({ id: p.id, number: p.number })),
    );
    // The fee line names no PaymentIntent, so it has no invoice.
    expect(r.payments.find((p) => p.kind === "fee")?.invoice).toBeNull();
  });

  it("a payout of one payment maps it to its invoice", async () => {
    const paid = await seedPaid("solo");
    fakeStripeState.payoutTransactions.set(payoutId("one"), [tx("solo", paid.pi)]);
    const r = await open(payoutId("one"));
    expect(r.paymentCount).toBe(1);
    expect(r.payments[0]?.invoice).toEqual({ id: paid.id, number: paid.number });
  });

  it("an empty payout answers no rows and does not throw", async () => {
    const r = await open(payoutId("empty"));
    expect(r).toEqual({ payments: [], count: 0, paymentCount: 0, netMinor: 0, hasMore: false });
  });

  it("a payout that names no PaymentIntent (no refs) answers its rows with no invoice", async () => {
    fakeStripeState.payoutTransactions.set(payoutId("nopi"), [
      tx("f1", null, "fee"),
      tx("o1", null, "other"),
    ]);
    const r = await open(payoutId("nopi"));
    expect(r.count).toBe(2);
    expect(r.payments.map((p) => p.invoice)).toEqual([null, null]);
  });
});
