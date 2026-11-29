import { fromPublicId, withTenant } from "@academorix/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { commerce } from "~encore/clients";

import { idem } from "../../../../../../lib/testing";
import { fakeStripe } from "../../../__tests__/fake-stripe";
import { getOrm } from "../../../database/orm";
import { makeWorld, type World } from "../../../__tests__/test-world";

/*
 * Card on file at the desk (ACA-2442): the desk lists the order's payer's saved cards (brand +
 * last 4 only), charges one with the payer's recorded consent, off-session on the academy's
 * account, and never reaches another academy's order or card. Needs the Encore test environment
 * (Postgres); the provider is the recording fake, never Stripe.
 */

const stripe = fakeStripe();
afterAll(() => stripe.restore());

let A: World;
let B: World;
let kit: string;

async function order(w: World, productId: string) {
  return commerce.createOrderEndpoint(
    {
      idempotencyKey: idem(),
      payerUserId: w.family.userID,
      scopeId: w.dubai.id,
      lines: [{ productId, quantity: 1 }],
      submit: true,
    },
    { authData: w.owner },
  );
}

async function product(w: World) {
  return (
    await commerce.upsertProduct(
      {
        idempotencyKey: idem(),
        kind: "kit",
        name: "Training top",
        description: "",
        priceMinor: 9_000,
        currency: "AED",
        returnWindowDays: null,
        variants: [],
        sessions: null,
        active: true,
      },
      { authData: w.owner },
    )
  ).id;
}

async function saveCard(who: World["family"], ref: string, last4: string, expYear = 2034) {
  return commerce.addPaymentMethod(
    {
      idempotencyKey: idem(),
      provider: "stripe",
      brand: "visa",
      last4,
      expMonth: 12,
      expYear,
      providerRef: ref,
      makeDefault: true,
    },
    { authData: who },
  );
}

/** A saved card whose expiry has passed since it was saved (an expired card can't be saved). */
async function expire(w: World, paymentMethodId: string) {
  await withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
    em.execute(`UPDATE payment_methods SET exp_month = 12, exp_year = 2020 WHERE id = ?::uuid`, [
      fromPublicId("paymentMethod", paymentMethodId),
    ]),
  );
}

beforeAll(async () => {
  A = await makeWorld("dcard-a");
  B = await makeWorld("dcard-b");
  kit = await product(A);
});

describe("desk card on file", () => {
  it("lists the payer's cards (brand + last 4, never the provider ref) and charges one with consent", async () => {
    const pm = await saveCard(A.family, "pm_desk_ok", "4242");
    const o = await order(A, kit);
    const listed = await commerce.deskSavedCards({ id: o.id }, { authData: A.frontDesk });
    expect(listed.amountDue.amountMinor).toBeGreaterThan(0);
    const card = listed.cards.find((c) => c.id === pm.id);
    expect(card).toMatchObject({ brand: "visa", last4: "4242", blocked: null });
    expect(JSON.stringify(listed)).not.toContain("pm_desk_ok");

    // No consent, no charge.
    await expect(
      commerce.chargeDeskCardOnFile(
        { idempotencyKey: idem(), id: o.id, paymentMethodId: pm.id, payerConsented: false },
        { authData: A.frontDesk },
      ),
    ).rejects.toMatchObject({ code: "invalid_argument" });

    const key = idem();
    const charged = await commerce.chargeDeskCardOnFile(
      { idempotencyKey: key, id: o.id, paymentMethodId: pm.id, payerConsented: true },
      { authData: A.frontDesk },
    );
    expect(charged.cardCharge).toMatchObject({
      amount: listed.amountDue,
      brand: "visa",
      last4: "4242",
    });
    // Off-session on the saved card, keyed per desk request.
    stripe.assertSent({ method: "createPaymentIntent" });
    // A second press while the first charge is going through is refused, never a second charge.
    await expect(
      commerce.chargeDeskCardOnFile(
        { idempotencyKey: idem(), id: o.id, paymentMethodId: pm.id, payerConsented: true },
        { authData: A.frontDesk },
      ),
    ).rejects.toMatchObject({ code: "failed_precondition" });
  });

  it("refuses an expired card and another payer's card", async () => {
    const o = await order(A, kit);
    const old = await saveCard(A.family, "pm_desk_old", "1111");
    await expire(A, old.id);
    const other = await saveCard(A.family2, "pm_desk_other", "2222");
    const listed = await commerce.deskSavedCards({ id: o.id }, { authData: A.frontDesk });
    expect(listed.cards.find((c) => c.id === old.id)?.blocked).toBe("expired");
    // Only the order's payer's cards are listed.
    expect(listed.cards.map((c) => c.id)).not.toContain(other.id);
    await expect(
      commerce.chargeDeskCardOnFile(
        { idempotencyKey: idem(), id: o.id, paymentMethodId: old.id, payerConsented: true },
        { authData: A.frontDesk },
      ),
    ).rejects.toMatchObject({ code: "failed_precondition" });
    await expect(
      commerce.chargeDeskCardOnFile(
        { idempotencyKey: idem(), id: o.id, paymentMethodId: other.id, payerConsented: true },
        { authData: A.frontDesk },
      ),
    ).rejects.toMatchObject({ code: "invalid_argument" });
  });

  it("isolation: another academy's staff and a family get nothing", async () => {
    const pm = await saveCard(A.family, "pm_desk_iso", "4444");
    const o = await order(A, kit);
    // Another academy's desk: not found, never a hint the order or card exists.
    await expect(
      commerce.deskSavedCards({ id: o.id }, { authData: B.frontDesk }),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(
      commerce.chargeDeskCardOnFile(
        { idempotencyKey: idem(), id: o.id, paymentMethodId: pm.id, payerConsented: true },
        { authData: B.owner },
      ),
    ).rejects.toMatchObject({ code: "not_found" });
    // A family member (even the payer) can't charge from the desk.
    await expect(
      commerce.deskSavedCards({ id: o.id }, { authData: A.family }),
    ).rejects.toMatchObject({ code: "permission_denied" });
    await expect(
      commerce.chargeDeskCardOnFile(
        { idempotencyKey: idem(), id: o.id, paymentMethodId: pm.id, payerConsented: true },
        { authData: A.family },
      ),
    ).rejects.toMatchObject({ code: "permission_denied" });
    // B's own order can't be paid with A's card (the card is looked up under B's tenant).
    const kitB = await product(B);
    const oB = await order(B, kitB);
    await expect(
      commerce.chargeDeskCardOnFile(
        { idempotencyKey: idem(), id: oB.id, paymentMethodId: pm.id, payerConsented: true },
        { authData: B.frontDesk },
      ),
    ).rejects.toMatchObject({ code: "invalid_argument" });
  });
});
