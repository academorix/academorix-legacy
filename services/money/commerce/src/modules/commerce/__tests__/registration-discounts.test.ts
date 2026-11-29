import { randomBytes } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { commerce } from "~encore/clients";

import { idem } from "../../../../../../lib/testing";
import { makeWorld, type World } from "../../../__tests__/test-world";
import { overrideInstalmentPlans } from "../services/instalments";

/*
 * Row 12.17: a discount that targets `registration` comes off the first membership invoice of
 * an accepted registration; a code that doesn't apply is skipped (the registration stands).
 * One that targets `payment_plan` comes off an invoice before it is split into instalments.
 */

let W: World;

const discount = (code: string, appliesTo: string[], perPayerLimit: number | null) =>
  commerce.upsertDiscount(
    {
      idempotencyKey: idem(),
      name: `Discount ${code}`,
      code,
      kind: "percent",
      value: 2_000,
      currency: null,
      appliesTo,
      validFrom: null,
      validUntil: null,
      maxRedemptions: null,
      perPayerLimit,
      minSubtotalMinor: 0,
      active: true,
    },
    { authData: W.owner },
  );

async function firstInvoice(promoCode: string | null) {
  const m = await commerce.startMembership(
    {
      athleteId: W.athleteId,
      payerUserId: W.family.userID,
      scopeId: W.dubai.id,
      planName: "Monthly squad",
      priceMinor: 45_000,
      cadence: "monthly",
      startsOn: new Date().toISOString().slice(0, 10),
      promoCode,
      sourceKey: `reg-${randomBytes(6).toString("hex")}`,
    },
    { authData: W.owner },
  );
  const { invoices } = await commerce.adminInvoices({}, { authData: W.finance });
  return invoices.find((i) => i.membershipId === m.id)!;
}

const firstInvoiceTotal = async (promoCode: string | null) =>
  (await firstInvoice(promoCode)).total.amountMinor;

const plan = (invoiceId: string, promoCode: string | null) =>
  commerce.createPaymentPlan(
    {
      idempotencyKey: idem(),
      invoiceId,
      count: 2,
      firstDueOn: "2099-01-01",
      interval: "monthly",
      autopay: false,
      promoCode,
    },
    { authData: W.finance },
  );

beforeAll(async () => {
  overrideInstalmentPlans(true); // plans are refused by default (money audit J-L4)
  W = await makeWorld("rgd");
  await discount("WELCOME20", ["registration"], 1);
  await discount("KITONLY", ["kit"], null);
  await discount("PLAN20", ["payment_plan"], 1);
});

describe("registration discounts", () => {
  it("takes a registration discount off the first invoice, once per payer", async () => {
    expect(await firstInvoiceTotal("welcome20")).toBe(37_800); // (45 000 − 20%) + 5% VAT
    expect(await firstInvoiceTotal("WELCOME20")).toBe(47_250); // per-payer limit reached
  });

  it("skips a code that doesn't target registrations, or doesn't exist", async () => {
    expect(await firstInvoiceTotal("KITONLY")).toBe(47_250);
    expect(await firstInvoiceTotal("NOPE")).toBe(47_250);
    expect(await firstInvoiceTotal(null)).toBe(47_250);
  });

  it("rejects an unknown target when saving a discount", async () => {
    await expect(discount("BADTARGET", ["voucher"], null)).rejects.toMatchObject({
      code: "invalid_argument",
    });
  });
});

describe("payment plan discounts", () => {
  it("takes a payment-plan discount off before the split, once per payer", async () => {
    const inv = await firstInvoice(null); // 47 250 due
    const p = await plan(inv.id, "plan20");
    expect(p.instalments.map((i) => i.amount.amountMinor)).toEqual([18_900, 18_900]);
    const again = await firstInvoice(null);
    await expect(plan(again.id, "PLAN20")).rejects.toMatchObject({ code: "invalid_argument" });
  });

  it("rejects a code that doesn't target payment plans", async () => {
    const inv = await firstInvoice(null);
    await expect(plan(inv.id, "WELCOME20")).rejects.toMatchObject({ code: "invalid_argument" });
    await expect(plan(inv.id, "NOPE")).rejects.toMatchObject({ code: "invalid_argument" });
    expect((await plan(inv.id, null)).instalments).toHaveLength(2);
  });
});
