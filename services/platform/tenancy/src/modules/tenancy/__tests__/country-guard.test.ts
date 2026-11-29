import { randomBytes } from "node:crypto";

import { withTenant } from "@academorix/db";
import { afterEach, describe, expect, it } from "vitest";
import { tenancy } from "~encore/clients";

import { signStripePayload } from "@academorix/backend-kit/stripe-signature";
import { authAs, grant, idem, testSlug } from "../../../../../../lib/testing";
import { handleBillingWebhook } from "../../billing/actions/billing";
import {
  fakeBillingProvider,
  overrideBillingProvider,
  type ChargeEvidence,
} from "../../billing/services/billing-provider";
import { getOrm } from "../../../database/orm";

/*
 * Billing-country guard (row 20.17, owner decision 2026-10-18): the price book follows the pinned
 * billing country; a card / billing-address / VAT country on a MORE expensive book moves the
 * subscription up (prorated) and flags it; a cheaper one does nothing; a replay changes nothing.
 * The `low` book has no authored prices yet, so the EG academy is pinned on it directly.
 */

const SECRET = `whsec_test_${randomBytes(16).toString("hex")}`; // generated per run, never a real secret
const urls = {
  successUrl: "https://app.academorix.test/settings/billing?checkout=done",
  cancelUrl: "https://app.academorix.test/settings/billing?checkout=cancelled",
};

afterEach(() => overrideBillingProvider(null));

/** A subscribed academy, pinned on `book` / `country` / `currency` as sign-up would have. */
async function subscribed(
  label: string,
  pin: { book: "high" | "low"; country: string; currency: string },
) {
  const t = await tenancy.provisionTenant({
    accountId: null,
    accountName: `Guard ${label}`,
    slug: testSlug(label),
    name: `Guard ${label}`,
    businessType: "academy",
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [],
    flags: {},
    scopeConfig: { enabled: ["academy", "branch", "team"] },
  });
  const owner = authAs({ tenantID: t.tenantId, grants: [grant("owner", t.rootPath)] });
  await tenancy.setAcademyPlan({ plan: "pro", status: "trialing" }, { authData: owner });
  await tenancy.subscribeAcademyPlan(
    { idempotencyKey: idem(), plan: "pro", interval: "month", ...urls },
    { authData: owner },
  );
  const orm = await getOrm();
  const row = await withTenant(orm, { tenantID: t.tenantId }, async (em) => {
    await em.execute(
      `UPDATE tenant_subscriptions SET price_book = ?, price_book_version = 1, currency = ?, billing_country = ?`,
      [pin.book, pin.currency, pin.country],
    );
    return (
      await em.execute<{ customer_ref: string; subscription_ref: string }[]>(
        `SELECT customer_ref, subscription_ref FROM tenant_subscriptions`,
      )
    )[0]!;
  });
  return { ...t, owner, ...row };
}

async function state(tenantId: string) {
  const rows = await withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
    em.execute<
      {
        price_book: string;
        currency: string;
        billing_country: string;
        review_flag: string | null;
        review_note: string | null;
      }[]
    >(
      `SELECT price_book, currency, billing_country, review_flag, review_note FROM tenant_subscriptions`,
    ),
  );
  return rows[0]!;
}

/** The provider reports `ev`; `moves` collects every subscription price change. */
function payer(ev: Partial<ChargeEvidence>) {
  const moves: { priceRef: string; proration?: string; priceBook?: string }[] = [];
  overrideBillingProvider({
    ...fakeBillingProvider,
    chargeEvidence: async () => ({
      tenantId: null,
      cardCountries: [],
      addressCountry: null,
      taxCountries: [],
      ...ev,
    }),
    changePrice: async (p) => {
      moves.push({ priceRef: p.priceRef, proration: p.proration, priceBook: p.priceBook });
      return fakeBillingProvider.changePrice(p);
    },
  });
  return moves;
}

function checkoutCompleted(t: {
  tenantId: string;
  customer_ref: string;
  subscription_ref: string;
}) {
  const body = JSON.stringify({
    id: `evt_${randomBytes(8).toString("hex")}`,
    type: "checkout.session.completed",
    created: Math.floor(Date.now() / 1000),
    data: {
      object: {
        id: "cs_test_1",
        object: "checkout.session",
        customer: t.customer_ref,
        subscription: t.subscription_ref,
        metadata: { tenant_id: t.tenantId },
      },
    },
  });
  return () => handleBillingWebhook(body, signStripePayload(body, SECRET), SECRET);
}

describe("billing-country guard", () => {
  it("EG sign-up + AE card: moved to the high book, prorated, flagged", async () => {
    const t = await subscribed("eg", { book: "low", country: "EG", currency: "EGP" });
    const moves = payer({ cardCountries: ["AE"], addressCountry: "EG" });
    expect(await checkoutCompleted(t)()).toEqual({ status: 200, outcome: "applied" });
    expect(moves).toHaveLength(1);
    expect(moves[0]).toMatchObject({ proration: "create_prorations", priceBook: "high" });
    const s = await state(t.tenantId);
    expect(s).toMatchObject({
      price_book: "high",
      billing_country: "EG",
      review_flag: "country_mismatch",
    });
    expect(s.review_note).toContain("card AE");
    expect(s.review_note).toContain("pinned EG");
  });

  it("AE sign-up + AE card: nothing changes", async () => {
    const t = await subscribed("ae", { book: "high", country: "AE", currency: "AED" });
    const moves = payer({ cardCountries: ["AE"], addressCountry: "AE", taxCountries: ["AE"] });
    expect(await checkoutCompleted(t)()).toEqual({ status: 200, outcome: "ignored" });
    expect(moves).toHaveLength(0);
    expect(await state(t.tenantId)).toMatchObject({ price_book: "high", review_flag: null });
  });

  it("AE sign-up + EG card: a cheaper book never applies", async () => {
    const t = await subscribed("ae-eg", { book: "high", country: "AE", currency: "AED" });
    const moves = payer({ cardCountries: ["EG"], addressCountry: "EG" });
    expect(await checkoutCompleted(t)()).toEqual({ status: 200, outcome: "ignored" });
    expect(moves).toHaveLength(0);
    expect(await state(t.tenantId)).toMatchObject({ price_book: "high", review_flag: null });
  });

  it("a replayed webhook does not update the subscription twice", async () => {
    const t = await subscribed("replay", { book: "low", country: "EG", currency: "EGP" });
    const moves = payer({ cardCountries: ["SA"] });
    const send = checkoutCompleted(t);
    expect((await send()).status).toBe(200);
    expect((await send()).status).toBe(200);
    expect(moves).toHaveLength(1);
  });

  it("a VAT number from a high-book country counts too", async () => {
    const t = await subscribed("vat", { book: "low", country: "EG", currency: "EGP" });
    const moves = payer({ cardCountries: ["EG"], taxCountries: ["AE"] });
    await checkoutCompleted(t)();
    expect(moves).toHaveLength(1);
  });

  it("an operator clears the flag; the billing country changes only through the operator action", async () => {
    const t = await subscribed("resolve", { book: "low", country: "EG", currency: "EGP" });
    payer({ cardCountries: ["AE"] });
    await checkoutCompleted(t)();
    await tenancy.opsResolveCountryReview({
      id: t.tenantId,
      action: "set_country",
      country: "ae",
      reason: "Verified trade licence",
      key: idem(),
    });
    expect(await state(t.tenantId)).toMatchObject({
      billing_country: "AE",
      review_flag: "country_mismatch",
    });
    await tenancy.opsResolveCountryReview({
      id: t.tenantId,
      action: "clear",
      reason: "Reviewed",
      key: idem(),
    });
    expect(await state(t.tenantId)).toMatchObject({ review_flag: null, review_note: null });
    await expect(
      tenancy.opsResolveCountryReview({
        id: t.tenantId,
        action: "clear",
        reason: " ",
        key: idem(),
      }),
    ).rejects.toMatchObject({ code: "invalid_argument" });
  });
});
