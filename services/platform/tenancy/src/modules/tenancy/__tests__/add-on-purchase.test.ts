import { randomBytes } from "node:crypto";

import { withGlobal, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { tenancy } from "~encore/clients";

import { signStripePayload } from "@academorix/backend-kit/stripe-signature";
import { authAs, grant, idem, testSlug } from "../../../../../service-kit/testing";
import { addOnSettlements, addOnTerms } from "../actions/add-on-purchase-rule";
import { handleBillingWebhook } from "../../billing/actions/billing.action";
import { getOrm as websiteOrm } from "../../../../../../sites/website/src/database/orm";
import { billingProvider } from "../../billing/services/billing-provider.service";
import { getOrm } from "../../../database/orm";

/*
 * Buying an add-on yourself (ACA-750, row 0.14) on the local fake provider: the price on the
 * academy's plan and interval, buying needs a running plan, a bought add-on stops at the end of
 * its paid period and can be resumed without a second charge, a plan that includes it stops the
 * charge, Stripe ending its subscription ends it, its invoices never touch the plan's unpaid
 * clock, and another academy sees none of it.
 */

const SECRET = `whsec_test_${randomBytes(16).toString("hex")}`; // generated per run, never a real secret
const urls = {
  successUrl: "https://app.academorix.test/settings/billing?checkout=done",
  cancelUrl: "https://app.academorix.test/settings/billing?checkout=cancelled",
};
const DAY = 86_400_000;

async function academy(label: string) {
  const t = await tenancy.provisionTenant({
    accountId: null,
    accountName: `Add-on buy ${label}`,
    slug: testSlug(label),
    name: `Add-on buy ${label}`,
    businessType: "academy",
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [],
    flags: {},
    scopeConfig: { enabled: ["academy", "branch", "team"] },
  });
  const owner = authAs({ tenantID: t.tenantId, grants: [grant("owner", t.rootPath)] });
  const coach = authAs({ tenantID: t.tenantId, grants: [grant("coach", t.rootPath)] });
  await tenancy.setAcademyPlan({ plan: "pro", status: "trialing" }, { authData: owner });
  return { ...t, owner, coach };
}

async function customerOf(tenantId: string): Promise<string> {
  const rows = await withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
    em.execute<{ customer_ref: string }[]>(`SELECT customer_ref FROM tenant_subscriptions`),
  );
  const row = rows[0];
  if (!row) throw new Error(`no subscription row for ${tenantId}`);
  return row.customer_ref;
}

async function unpaidSince(tenantId: string): Promise<Date | null> {
  const rows = await withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
    em.execute<{ unpaid_since: Date | null }[]>(`SELECT unpaid_since FROM tenant_subscriptions`),
  );
  return rows[0]?.unpaid_since ?? null;
}

let clock = Math.floor(Date.now() / 1000);
function event(type: string, object: Record<string, unknown>) {
  const body = JSON.stringify({
    id: `evt_${randomBytes(8).toString("hex")}`,
    type,
    created: ++clock,
    data: { object },
  });
  return handleBillingWebhook(body, signStripePayload(body, SECRET), SECRET);
}

/** Set the Ops status chip of the White label's landing page (migration 5 seeds it Live). */
async function setWhiteLabelChip(status: "coming" | "live") {
  await withGlobal(await websiteOrm(), (em) =>
    em.execute(
      `INSERT INTO website_status_chips (key, label, kind, status, notes, changed_by, changed_at, reason)
       VALUES (?, 'Add-on: White label', 'page', ?, '{}', NULL, now(), 'add-on purchase test')
       ON CONFLICT (key) DO UPDATE SET status = EXCLUDED.status, changed_at = now()`,
      ["/pricing/add-ons/white-label", status],
    ),
  );
}

async function ownDomain(authData: ReturnType<typeof authAs>) {
  const row = (await tenancy.billingAddOns({ authData })).addOns.find((x) => x.id === "own_domain");
  if (!row) throw new Error("the own domain is missing from the add-on list");
  return row;
}

describe("add-on purchase rule", () => {
  it("prices the own domain on Starter and Pro, monthly and yearly (10 months for 12)", () => {
    expect(addOnTerms("own_domain", "pro", "month", "AED")).toEqual({
      sold: true,
      amountMinor: 2_900,
      currency: "AED",
      interval: "month",
    });
    expect(addOnTerms("own_domain", "pro", "year", "aed")).toMatchObject({
      sold: true,
      amountMinor: 29_000,
    });
    expect(addOnTerms("own_domain", "starter", "month", "USD")).toMatchObject({
      sold: true,
      amountMinor: 900,
      currency: "USD",
    });
  });

  it("says why an add-on can't be bought here", () => {
    expect(addOnTerms("own_domain", "business", "month", "AED")).toEqual({
      sold: false,
      why: "included",
    });
    expect(addOnTerms("own_domain", "pro", "month", "EUR")).toEqual({
      sold: false,
      why: "no_price",
    });
    expect(addOnTerms("white_label", "starter", "month", "AED")).toEqual({
      sold: false,
      why: "not_sold",
    });
    // Capacity is bought by the number (organization billing), the branded app yearly with sales.
    expect(addOnTerms("extra_branch", "pro", "month", "AED")).toEqual({
      sold: false,
      why: "not_self_serve",
    });
    expect(addOnTerms("branded_app", "business", "month", "AED")).toEqual({
      sold: false,
      why: "not_self_serve",
    });
  });

  it("settles add-on subscriptions after a plan change", () => {
    const end = new Date(Date.now() + 20 * DAY);
    const sub = (addOn: string, cancelAtPeriodEnd = false) => ({
      id: `sub_${addOn}`,
      addOn,
      status: "active",
      currentPeriodEnd: end,
      cancelAtPeriodEnd,
    });
    // Business includes the own domain: its charge stops with the paid period, and so does the record.
    expect(
      addOnSettlements({ plan: "business", planStatus: "active", subs: [sub("own_domain")] }),
    ).toEqual([
      {
        subscriptionRef: "sub_own_domain",
        addOn: "own_domain",
        action: "cancel_at_period_end",
        endAt: end,
        why: "included_on_plan",
      },
    ]);
    // Starter doesn't sell white label: the charge stops, the downgrade rule ends the record.
    expect(
      addOnSettlements({ plan: "starter", planStatus: "active", subs: [sub("white_label")] }),
    ).toMatchObject([{ action: "cancel_at_period_end", endAt: null, why: "not_on_plan" }]);
    // Still sold, already stopping, or not ours: nothing to do.
    expect(
      addOnSettlements({
        plan: "pro",
        planStatus: "active",
        subs: [sub("own_domain"), sub("white_label", true), sub("not_an_add_on")],
      }),
    ).toEqual([]);
    // The plan subscription was cancelled: every add-on subscription ends now.
    expect(
      addOnSettlements({ plan: "pro", planStatus: "canceled", subs: [sub("own_domain", true)] }),
    ).toMatchObject([{ action: "cancel_now", endAt: "now", why: "plan_cancelled" }]);
  });
});

let A: Awaited<ReturnType<typeof academy>>;
let B: Awaited<ReturnType<typeof academy>>;

beforeAll(async () => {
  A = await academy("aoa");
  B = await academy("aob");
});

describe("buying an add-on", () => {
  it("before a plan runs: priced, but buying waits for a plan; a coach can't see or buy it", async () => {
    const r = await tenancy.billingAddOns({ authData: A.owner });
    expect(r.subscribed).toBe(false);
    expect(r.addOns.find((x) => x.id === "own_domain")).toMatchObject({
      amountMinor: 2_900,
      currency: "AED",
      interval: "month",
      notSold: null,
      active: false,
      canBuy: false,
      canCancel: false,
    });
    await expect(
      tenancy.buyAddOn({ idempotencyKey: idem(), addOn: "own_domain" }, { authData: A.owner }),
    ).rejects.toMatchObject({ code: "failed_precondition" });
    await expect(tenancy.billingAddOns({ authData: A.coach })).rejects.toMatchObject({
      code: "permission_denied",
    });
    await expect(
      tenancy.buyAddOn({ idempotencyKey: idem(), addOn: "own_domain" }, { authData: A.coach }),
    ).rejects.toMatchObject({ code: "permission_denied" });
    await expect(
      tenancy.buyAddOn({ idempotencyKey: idem(), addOn: "not_an_add_on" }, { authData: A.owner }),
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("buys the own domain on Pro; buying it again is refused", async () => {
    await tenancy.subscribeAcademyPlan(
      { idempotencyKey: idem(), plan: "pro", interval: "month", ...urls },
      { authData: A.owner },
    );
    expect((await ownDomain(A.owner)).canBuy).toBe(true);
    const key = idem();
    const r = await tenancy.buyAddOn(
      { idempotencyKey: key, addOn: "own_domain" },
      {
        authData: A.owner,
      },
    );
    expect(r.addOn).toMatchObject({
      active: true,
      source: "purchase",
      endsAt: null,
      canBuy: false,
      canCancel: true,
    });
    // The same request again is the same answer (idempotent), a new one is refused.
    expect(
      (await tenancy.buyAddOn({ idempotencyKey: key, addOn: "own_domain" }, { authData: A.owner }))
        .addOn.active,
    ).toBe(true);
    await expect(
      tenancy.buyAddOn({ idempotencyKey: idem(), addOn: "own_domain" }, { authData: A.owner }),
    ).rejects.toMatchObject({ code: "failed_precondition" });
    // A plan that includes it can't buy it.
    await expect(
      tenancy.buyAddOn({ idempotencyKey: idem(), addOn: "e_signatures" }, { authData: A.owner }),
    ).rejects.toMatchObject({ code: "failed_precondition" });
  });

  it("never charges for an add-on this environment can't run (ACA-2971): refused first, nothing bought", async () => {
    // `encore test` has no WhatsApp phone number id, like production today: Own WhatsApp number is
    // not configured here. The one start rule answers before the plan, the terms or any charge.
    const before = (await tenancy.billingAddOns({ authData: A.owner })).addOns.find(
      (x) => x.id === "whatsapp_number",
    );
    expect(before).toMatchObject({ active: false, canBuy: false });
    await expect(
      tenancy.buyAddOn({ idempotencyKey: idem(), addOn: "whatsapp_number" }, { authData: A.owner }),
    ).rejects.toMatchObject({
      code: "failed_precondition",
      message: expect.stringContaining("This add-on isn't available yet."),
    });
    // No add-on subscription at the provider (nothing charged) and no entitlement row.
    const p = billingProvider();
    if (!p) throw new Error("the local fake billing provider is missing");
    const subs = await p.addOnSubscriptions(await customerOf(A.tenantId));
    expect(subs.filter((x) => x.addOn === "whatsapp_number")).toEqual([]);
    const after = (await tenancy.billingAddOns({ authData: A.owner })).addOns.find(
      (x) => x.id === "whatsapp_number",
    );
    expect(after).toMatchObject({ active: false, source: null, canCancel: false });
    const rows = await withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
      em.execute<{ n: number }[]>(
        `SELECT 1 AS n FROM tenant_add_ons WHERE add_on = 'whatsapp_number'`,
      ),
    );
    expect(rows).toEqual([]);
  });

  it("no trial of an add-on this environment can't run either (ACA-2971)", async () => {
    await expect(
      tenancy.startAddOnTrial(
        { idempotencyKey: idem(), addOn: "whatsapp_number" },
        { authData: A.owner },
      ),
    ).rejects.toMatchObject({
      code: "failed_precondition",
      message: expect.stringContaining("This add-on isn't available yet."),
    });
    const rows = await withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
      em.execute<{ n: number }[]>(
        `SELECT 1 AS n FROM tenant_add_ons WHERE add_on = 'whatsapp_number'`,
      ),
    );
    expect(rows).toEqual([]);
  });

  it("never sells or tries an add-on the Apps store shows Coming here (Ops chip; ACA-2971 s2)", async () => {
    // The academy's own starts read the store's status here, as the console's install does. The
    // White label's Ops chip is switched to Coming for this test and back to Live after it.
    const whiteLabel = async () =>
      (await tenancy.billingAddOns({ authData: A.owner })).addOns.find(
        (x) => x.id === "white_label",
      );
    await setWhiteLabelChip("coming");
    try {
      expect(await whiteLabel()).toMatchObject({ active: false, notSold: null, canBuy: false });
      const notAvailable = {
        code: "failed_precondition",
        message: expect.stringContaining("This add-on isn't available yet."),
      };
      await expect(
        tenancy.buyAddOn({ idempotencyKey: idem(), addOn: "white_label" }, { authData: A.owner }),
      ).rejects.toMatchObject(notAvailable);
      await expect(
        tenancy.startAddOnTrial(
          { idempotencyKey: idem(), addOn: "white_label" },
          { authData: A.owner },
        ),
      ).rejects.toMatchObject(notAvailable);
      // Nothing charged at the provider, no entitlement row.
      const p = billingProvider();
      if (!p) throw new Error("the local fake billing provider is missing");
      const subs = await p.addOnSubscriptions(await customerOf(A.tenantId));
      expect(subs.filter((x) => x.addOn === "white_label")).toEqual([]);
      const rows = await withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
        em.execute<{ n: number }[]>(
          `SELECT 1 AS n FROM tenant_add_ons WHERE add_on = 'white_label'`,
        ),
      );
      expect(rows).toEqual([]);
    } finally {
      await setWhiteLabelChip("live");
    }
    // Back to Live: the Billing page offers it again.
    expect(await whiteLabel()).toMatchObject({ active: false, canBuy: true });
  });

  it("stops at the end of the paid period, and buying it again resumes it", async () => {
    const stopped = await tenancy.cancelAddOn(
      { idempotencyKey: idem(), addOn: "own_domain" },
      { authData: A.owner },
    );
    expect(stopped.addOn).toMatchObject({ active: true, canBuy: true, canCancel: false });
    expect(stopped.addOn.endsAt).not.toBeNull();
    expect(new Date(stopped.addOn.endsAt ?? 0).getTime()).toBeGreaterThan(Date.now() + DAY);
    const resumed = await tenancy.buyAddOn(
      { idempotencyKey: idem(), addOn: "own_domain" },
      { authData: A.owner },
    );
    expect(resumed.addOn).toMatchObject({ active: true, endsAt: null, canCancel: true });
    // Something never bought here can't be stopped here.
    await expect(
      tenancy.cancelAddOn({ idempotencyKey: idem(), addOn: "white_label" }, { authData: A.owner }),
    ).rejects.toMatchObject({ code: "failed_precondition" });
  });

  it("an add-on invoice never starts the plan's unpaid clock", async () => {
    const customer = await customerOf(A.tenantId);
    const out = await event("invoice.payment_failed", {
      id: `in_${randomBytes(6).toString("hex")}`,
      object: "invoice",
      customer,
      parent: {
        subscription_details: {
          metadata: { tenant_id: A.tenantId, kind: "add_on", add_on: "own_domain" },
        },
      },
    });
    expect(out).toEqual({ status: 200, outcome: "ignored" });
    expect(await unpaidSince(A.tenantId)).toBeNull();
  });

  it("moving to Business, which includes it, stops the charge at the end of the paid period", async () => {
    await tenancy.subscribeAcademyPlan(
      { idempotencyKey: idem(), plan: "business", interval: "month", ...urls },
      { authData: A.owner },
    );
    const od = await ownDomain(A.owner);
    expect(od).toMatchObject({ active: true, source: "purchase", notSold: "included" });
    expect(od.endsAt).not.toBeNull();
  });

  it("Stripe ending an add-on subscription ends the add-on", async () => {
    await tenancy.subscribeAcademyPlan(
      { idempotencyKey: idem(), plan: "pro", interval: "year", ...urls },
      { authData: B.owner },
    );
    const bought = await tenancy.buyAddOn(
      { idempotencyKey: idem(), addOn: "own_domain" },
      { authData: B.owner },
    );
    expect(bought.addOn).toMatchObject({ active: true, amountMinor: 29_000, interval: "year" });
    const customer = await customerOf(B.tenantId);
    const gone = {
      id: `sub_${randomBytes(6).toString("hex")}`,
      object: "subscription",
      customer,
      status: "canceled",
      metadata: { tenant_id: B.tenantId, kind: "add_on", add_on: "own_domain" },
    };
    // Another academy's customer under B's id moves nothing.
    expect(
      await event("customer.subscription.deleted", {
        ...gone,
        customer: await customerOf(A.tenantId),
      }),
    ).toEqual({ status: 200, outcome: "ignored" });
    expect((await ownDomain(B.owner)).active).toBe(true);
    expect(await event("customer.subscription.deleted", gone)).toEqual({
      status: 200,
      outcome: "applied",
    });
    expect(await ownDomain(B.owner)).toMatchObject({ active: false, canBuy: true });
  });

  it("is tenant-isolated: B never sees A's add-ons", async () => {
    const a = await ownDomain(A.owner);
    const b = await ownDomain(B.owner);
    expect(a.active).toBe(true);
    expect(b.active).toBe(false);
  });
});
