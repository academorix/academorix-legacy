import { randomBytes } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { commerce } from "~encore/clients";

import { idem } from "../../lib/testing";
import { makeWorld, type World } from "./test-world";

/*
 * Row 12.17: a discount that targets `registration` comes off the first membership invoice of
 * an accepted registration; a code that doesn't apply is skipped (the registration stands).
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

async function firstInvoiceTotal(promoCode: string | null): Promise<number> {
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
  return invoices.find((i) => i.membershipId === m.id)!.total.amountMinor;
}

beforeAll(async () => {
  W = await makeWorld("rgd");
  await discount("WELCOME20", ["registration"], 1);
  await discount("KITONLY", ["kit"], null);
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
