import { newPublicId, withTenant } from "@academorix/db";
import { randomBytes } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { commerce } from "~encore/clients";

import { authAs, grant, idem } from "../../lib/testing";
import { billMemberships } from "./internal";
import { getOrm } from "./orm";
import { signStripePayload } from "./stripe";
import { makeWorld, type World } from "./test-world";
import { handleStripeWebhook } from "./webhook";

/*
 * Pilot billing (api-billing.ts, api-wallets.ts): Finance › Invoices (issue, void, remind, a
 * transfer / cash payment), Finance › Memberships (board + desk changes), the payer's own
 * membership actions, the family home's billing half, wallets, and saving a card through a
 * (fake) SetupIntent + the signed webhook. No secrets: the provider is the local fake.
 */

const SECRET = `whsec_test_${randomBytes(16).toString("hex")}`; // generated per run, never a real secret

let W: World;
let planId: string;
let otherPlanId: string;
let membershipId: string;
let firstInvoiceId: string;

async function ledgerSum(w: World, account: string): Promise<number> {
  const rows = await withTenant(await getOrm(), w.owner, (em) =>
    em.execute<{ s: string }[]>(
      `SELECT COALESCE(SUM(amount_minor), 0)::text AS s FROM ledger_entries WHERE account = ?`,
      [account],
    ),
  );
  return Number(rows[0]!.s);
}

beforeAll(async () => {
  W = await makeWorld("bil");
  const plan = (name: string, priceMinor: number) =>
    commerce.upsertPlan(
      {
        idempotencyKey: idem(),
        name,
        cadence: "monthly",
        priceMinor,
        currency: "AED",
        teamId: null,
        description: name,
        active: true,
      },
      { authData: W.owner },
    );
  planId = (await plan("Monthly squad", 45_000)).id;
  otherPlanId = (await plan("Monthly squad plus", 60_000)).id;
  const m = await commerce.startMembership(
    {
      athleteId: W.athleteId,
      payerUserId: W.family.userID,
      scopeId: W.dubai.id,
      planId,
      planName: "Monthly squad",
      priceMinor: 45_000,
      cadence: "monthly",
      startsOn: new Date().toISOString().slice(0, 10),
      sourceKey: `bil-${randomBytes(6).toString("hex")}`,
    },
    { authData: W.owner },
  );
  membershipId = m.id;
  const inv = await commerce.adminInvoices({}, { authData: W.finance });
  firstInvoiceId = inv.invoices.find((i) => i.membershipId === membershipId)!.id;
});

describe("Finance › Invoices", () => {
  it("lists invoices with athlete / payer / team names and the derived amount due", async () => {
    const { invoices } = await commerce.adminInvoices({}, { authData: W.finance });
    const row = invoices.find((i) => i.id === firstInvoiceId)!;
    expect(row).toMatchObject({ status: "issued", payerUserId: W.family.userID });
    expect(row.total.amountMinor).toBe(47_250); // 45 000 + 5% VAT
    expect(row.amountDue.amountMinor).toBe(47_250);
    expect(typeof row.athleteName).toBe("string");
    expect(typeof row.payerName).toBe("string");
  });

  it("issues a one-off invoice to the membership payer and posts it to the ledger", async () => {
    const before = await ledgerSum(W, `receivable:${W.family.userID}`);
    const due = new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10);
    const row = await commerce.issueOneOffInvoice(
      {
        idempotencyKey: idem(),
        athleteId: W.athleteId,
        description: "Private session pack × 5",
        amountMinor: 10_000,
        dueOn: due,
        notes: "Thanks!",
      },
      { authData: W.finance },
    );
    expect(row).toMatchObject({ status: "issued", dueOn: due, notes: "Thanks!" });
    expect(row.payerUserId).toBe(W.family.userID);
    expect(row.total.amountMinor).toBe(10_500);
    expect(await ledgerSum(W, `receivable:${W.family.userID}`)).toBe(before + 10_500);
  });

  it("refuses a one-off invoice from a family account and a bad amount", async () => {
    const due = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
    const input = {
      idempotencyKey: idem(),
      athleteId: W.athleteId,
      description: "x",
      amountMinor: 1_000,
      dueOn: due,
    };
    await expect(commerce.issueOneOffInvoice(input, { authData: W.family })).rejects.toMatchObject({
      code: "permission_denied",
    });
    await expect(
      commerce.issueOneOffInvoice(
        { ...input, idempotencyKey: idem(), amountMinor: 0 },
        { authData: W.finance },
      ),
    ).rejects.toMatchObject({ code: "invalid_argument" });
  });

  it("records a bank transfer in two parts: partially paid, then paid (Dr bank, Cr receivable)", async () => {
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
    const bank0 = await ledgerSum(W, "bank");
    const part = await commerce.recordInvoicePayment(
      {
        id: inv.id,
        idempotencyKey: idem(),
        method: "transfer",
        amountMinor: 5_000,
        reference: "TRX-001",
      },
      { authData: W.finance },
    );
    expect(part).toMatchObject({ status: "partially_paid" });
    expect(part.amountDue.amountMinor).toBe(16_000);
    const key = idem();
    const body = {
      id: inv.id,
      idempotencyKey: key,
      method: "cash" as const,
      amountMinor: 16_000,
      reference: "RCPT-9",
    };
    const paid = await commerce.recordInvoicePayment(body, { authData: W.frontDesk });
    expect(paid).toMatchObject({ status: "paid" });
    expect(paid.amountDue.amountMinor).toBe(0);
    // A replay is the same answer and posts nothing twice.
    const again = await commerce.recordInvoicePayment(body, { authData: W.frontDesk });
    expect(again.status).toBe("paid");
    expect(await ledgerSum(W, "bank")).toBe(bank0 + 5_000);
    await expect(
      commerce.recordInvoicePayment(
        { ...body, idempotencyKey: idem(), amountMinor: 1 },
        { authData: W.finance },
      ),
    ).rejects.toMatchObject({ code: "failed_precondition" });
    await expect(
      commerce.recordInvoicePayment(
        { ...body, idempotencyKey: idem(), method: "transfer", amountMinor: 1 },
        { authData: W.family },
      ),
    ).rejects.toMatchObject({ code: "permission_denied" });
  });

  it("voids an unpaid invoice with a reversing posting; a paid one needs a refund", async () => {
    const due = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
    const open = await commerce.issueOneOffInvoice(
      {
        idempotencyKey: idem(),
        athleteId: W.athleteId,
        description: "Duplicate charge",
        amountMinor: 3_000,
        dueOn: due,
      },
      { authData: W.finance },
    );
    const paid = await commerce.issueOneOffInvoice(
      {
        idempotencyKey: idem(),
        athleteId: W.athleteId,
        description: "Paid already",
        amountMinor: 1_000,
        dueOn: due,
      },
      { authData: W.finance },
    );
    await commerce.recordInvoicePayment(
      {
        id: paid.id,
        idempotencyKey: idem(),
        method: "cash",
        amountMinor: 1_050,
        reference: "R-1",
      },
      { authData: W.finance },
    );
    const receivable0 = await ledgerSum(W, `receivable:${W.family.userID}`);
    const r = await commerce.voidInvoices(
      { idempotencyKey: idem(), invoiceIds: [open.id, paid.id], reason: "Raised twice" },
      { authData: W.finance },
    );
    expect(r.ok).toEqual([open.id]);
    expect(r.failed).toEqual([{ id: paid.id, message: expect.stringMatching(/refund/i) }]);
    expect(await ledgerSum(W, `receivable:${W.family.userID}`)).toBe(receivable0 - 3_150);
    const { invoices } = await commerce.adminInvoices({ status: "void" }, { authData: W.finance });
    expect(invoices.find((i) => i.id === open.id)).toMatchObject({
      status: "void",
      voidReason: "Raised twice",
    });
    await expect(
      commerce.voidInvoices(
        { idempotencyKey: idem(), invoiceIds: [open.id], reason: "" },
        { authData: W.finance },
      ),
    ).rejects.toMatchObject({ code: "invalid_argument" });
  });

  it("reminds payers of open invoices once a day; a void invoice can't be reminded", async () => {
    const r = await commerce.remindInvoices(
      { idempotencyKey: idem(), invoiceIds: [firstInvoiceId] },
      { authData: W.finance },
    );
    expect(r).toEqual({ ok: [firstInvoiceId], failed: [] });
    const twice = await commerce.remindInvoices(
      { idempotencyKey: idem(), invoiceIds: [firstInvoiceId] },
      { authData: W.finance },
    );
    expect(twice.ok).toEqual([firstInvoiceId]);
    const { invoices } = await commerce.adminInvoices({ status: "void" }, { authData: W.finance });
    const v = await commerce.remindInvoices(
      { idempotencyKey: idem(), invoiceIds: [invoices[0]!.id] },
      { authData: W.finance },
    );
    expect(v.failed[0]?.message).toMatch(/open invoice/);
  });
});

describe("Finance › Memberships", () => {
  it("shows each membership with its plan, payer, renewal and balance", async () => {
    const b = await commerce.adminMemberships({}, { authData: W.frontDesk });
    expect(b.can.manage).toBe(true);
    const row = b.rows.find((r) => r.membership.id === membershipId)!;
    expect(row.plan).toMatchObject({ id: planId, name: "Monthly squad" });
    expect(row.membership).toMatchObject({ planId, status: "active", cancelAtPeriodEnd: false });
    expect(row.payer.userId).toBe(W.family.userID);
    expect(row.balance?.amountMinor).toBe(47_250);
    expect(row.renewalOn).toBe(row.membership.nextBillOn);
    expect(row.can).toEqual({
      pause: true,
      resume: false,
      cancel: true,
      changePlan: true,
      freeze: true,
    });
    expect(b.plans.map((p) => p.id)).toEqual(expect.arrayContaining([planId, otherPlanId]));
  });

  it("pauses (a reason is required), resumes, changes plan from next period, cancels at period end", async () => {
    const as = { authData: W.admin };
    await expect(
      commerce.adminUpdateMembership(
        { id: membershipId, idempotencyKey: idem(), kind: "pause", reason: " " },
        as,
      ),
    ).rejects.toMatchObject({ code: "invalid_argument" });
    const paused = await commerce.adminUpdateMembership(
      { id: membershipId, idempotencyKey: idem(), kind: "pause", reason: "Injury" },
      as,
    );
    expect(paused.membership.status).toBe("paused");
    expect(paused.membership.nextBillOn).toBeNull();
    expect(paused.can.resume).toBe(true);
    const resumed = await commerce.adminUpdateMembership(
      { id: membershipId, idempotencyKey: idem(), kind: "resume" },
      as,
    );
    expect(resumed.membership.status).toBe("active");
    expect(resumed.membership.pausedAt).toBeNull();
    const changed = await commerce.adminUpdateMembership(
      { id: membershipId, idempotencyKey: idem(), kind: "change_plan", planId: otherPlanId },
      as,
    );
    expect(changed.pendingPlan).toEqual({ id: otherPlanId, name: "Monthly squad plus" });
    expect(changed.plan.id).toBe(planId); // the price changes from the next period only
    const ending = await commerce.adminUpdateMembership(
      {
        id: membershipId,
        idempotencyKey: idem(),
        kind: "cancel",
        atPeriodEnd: true,
        reason: "Moving away",
      },
      as,
    );
    expect(ending.membership).toMatchObject({ status: "active", cancelAtPeriodEnd: true });
    expect(ending.renewalOn).toBe(ending.membership.currentPeriodEnd);
    await expect(
      commerce.adminUpdateMembership(
        { id: membershipId, idempotencyKey: idem(), kind: "resume" },
        as,
      ),
    ).rejects.toMatchObject({ code: "failed_precondition" });
  });

  it("is staff only (orders.manage)", async () => {
    await expect(commerce.adminMemberships({}, { authData: W.family })).rejects.toMatchObject({
      code: "permission_denied",
    });
  });

  it("the payer reactivates a membership set to cancel; another family can't touch it", async () => {
    const back = await commerce.payerUpdateMembership(
      { id: membershipId, idempotencyKey: idem(), action: "reactivate" },
      { authData: W.family },
    );
    expect(back.cancelAtPeriodEnd).toBe(false);
    expect(back.planId).toBe(planId);
    await expect(
      commerce.payerUpdateMembership(
        { id: membershipId, idempotencyKey: idem(), action: "pause" },
        { authData: W.family2 },
      ),
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("applies a plan change scheduled for the period end at the renewal invoice", async () => {
    // Its own athlete: changing the shared one's plan would leak into the family-home test below.
    const m = await commerce.startMembership(
      {
        athleteId: newPublicId("athlete"),
        payerUserId: W.family.userID,
        scopeId: W.dubai.id,
        planId,
        planName: "Monthly squad",
        priceMinor: 45_000,
        cadence: "monthly",
        startsOn: new Date().toISOString().slice(0, 10),
        sourceKey: `bil-${randomBytes(6).toString("hex")}`,
      },
      { authData: W.owner },
    );
    await commerce.adminUpdateMembership(
      { id: m.id, idempotencyKey: idem(), kind: "change_plan", planId: otherPlanId },
      { authData: W.admin },
    );
    await billMemberships(W.owner.tenantID!, m.nextBillOn!);
    const row = (await commerce.adminMemberships({}, { authData: W.admin })).rows.find(
      (r) => r.membership.id === m.id,
    )!;
    expect(row.plan.id).toBe(otherPlanId);
    expect(row.membership.price.amountMinor).toBe(60_000);
    expect(row.pendingPlan).toBeNull();
    const { invoices } = await commerce.adminInvoices({}, { authData: W.finance });
    const renewal = invoices.filter((i) => i.membershipId === m.id);
    expect(renewal).toHaveLength(2); // the first period + the renewal on the new plan
  });
});

describe("the family home (billing half)", () => {
  it("returns the payer's memberships with their plan, open invoices and cards", async () => {
    const f = await commerce.familyBilling({ authData: W.family });
    const m = f.memberships.find((x) => x.id === membershipId)!;
    // billMemberships earlier in the file renews tenant-wide and applies the pending plan change
    // to this membership too, so assert the join rather than which plan it ended on.
    expect(m).toMatchObject({ youPay: true });
    expect([planId, otherPlanId]).toContain(m.planId);
    expect(m.plan).toMatchObject({ id: m.planId, cadence: "monthly" });
    expect(f.openInvoices.some((i) => i.id === firstInvoiceId)).toBe(true);
    const other = await commerce.familyBilling({ authData: W.family2 });
    expect(other.memberships).toEqual([]);
    expect(other.openInvoices).toEqual([]);
  });

  it("a family reads its own invoice; another family gets not_found", async () => {
    const i = await commerce.familyInvoice({ id: firstInvoiceId }, { authData: W.family });
    expect(i.id).toBe(firstInvoiceId);
    await expect(
      commerce.familyInvoice({ id: firstInvoiceId }, { authData: W.family2 }),
    ).rejects.toMatchObject({ code: "not_found" });
    const all = await commerce.familyInvoices({}, { authData: W.family });
    expect(all.invoices.some((x) => x.id === firstInvoiceId)).toBe(true);
  });

  it("downloads the invoice as a PDF in English, Arabic and Russian; another family gets not_found", async () => {
    for (const lang of ["en", "ar", "ru"] as const) {
      const f = await commerce.invoicePdf({ id: firstInvoiceId, lang }, { authData: W.family });
      expect(f.contentType).toBe("application/pdf");
      expect(f.filename).toMatch(new RegExp(`-${lang}\\.pdf$`));
      expect(Buffer.from(f.content, "base64").subarray(0, 5).toString("latin1")).toBe("%PDF-");
    }
    await expect(
      commerce.invoicePdf({ id: firstInvoiceId }, { authData: W.family2 }),
    ).rejects.toMatchObject({ code: "not_found" });
    // finance.manage branch: staff holding it over the invoice's scope may download; outside it, not_found.
    const staff = await commerce.invoicePdf({ id: firstInvoiceId }, { authData: W.finance });
    expect(staff.contentType).toBe("application/pdf");
    const elsewhere = authAs({
      tenantID: W.tenantId,
      grants: [grant("finance", W.riyadh.path)],
      name: "Rana Finance",
    });
    await expect(
      commerce.invoicePdf({ id: firstInvoiceId }, { authData: elsewhere }),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(
      commerce.invoicePdf({ id: firstInvoiceId, lang: "fr" }, { authData: W.family }),
    ).rejects.toMatchObject({ code: "invalid_argument" });
  });

  it("pays an invoice with no saved card: a PaymentIntent for the device's sheet, settled by the webhook", async () => {
    const r = await commerce.payWithSplit(
      {
        idempotencyKey: idem(),
        invoiceId: firstInvoiceId,
        walletMinor: 0,
        paymentMethodId: null,
      },
      { authData: W.family },
    );
    expect(r.paymentIntent?.clientSecret).toMatch(/_secret_fake$/);
    expect(r.order).toBeNull();
    const body = JSON.stringify({
      id: `evt_${randomBytes(8).toString("hex")}`,
      type: "payment_intent.succeeded",
      data: {
        object: {
          id: r.paymentIntent!.providerRef,
          object: "payment_intent",
          amount: r.byCard.amountMinor,
          currency: "aed",
          status: "succeeded",
          metadata: { tenant_id: W.tenantId, invoice_id: firstInvoiceId },
        },
      },
    });
    const out = await handleStripeWebhook(body, signStripePayload(body, SECRET), SECRET);
    expect(out).toMatchObject({ status: 200, outcome: "applied" });
    const i = await commerce.familyInvoice({ id: firstInvoiceId }, { authData: W.family });
    expect(i.status).toBe("paid");
  });

  it("a card payment landing after the invoice was paid goes to the wallet, once (CXF-013)", async () => {
    const before = (await commerce.wallet({}, { authData: W.family })).balance.amountMinor;
    const pi = `pi_late_${randomBytes(6).toString("hex")}`;
    const event = () =>
      JSON.stringify({
        id: `evt_${randomBytes(8).toString("hex")}`,
        type: "payment_intent.succeeded",
        data: {
          object: {
            id: pi,
            object: "payment_intent",
            amount: 1_234,
            currency: "aed",
            status: "succeeded",
            metadata: { tenant_id: W.tenantId, invoice_id: firstInvoiceId },
          },
        },
      });
    const e1 = event();
    expect(await handleStripeWebhook(e1, signStripePayload(e1, SECRET), SECRET)).toMatchObject({
      status: 200,
      outcome: "applied",
    });
    const w = await commerce.wallet({}, { authData: W.family });
    expect(w.balance.amountMinor).toBe(before + 1_234);
    // Stripe sends the same intent again under a new event id: nothing more is credited.
    const e2 = event();
    expect(await handleStripeWebhook(e2, signStripePayload(e2, SECRET), SECRET)).toMatchObject({
      outcome: "ignored",
    });
    expect((await commerce.wallet({}, { authData: W.family })).balance.amountMinor).toBe(
      before + 1_234,
    );
  });
});

describe("saving a card (SetupIntent → webhook)", () => {
  it("creates one Stripe Customer per payer and a SetupIntent the sheet confirms", async () => {
    const a = await commerce.createCardSetup({ idempotencyKey: idem() }, { authData: W.family });
    expect(a).toMatchObject({ provider: "fake" });
    expect(a.clientSecret).toMatch(/^seti_fake_.*_secret_fake$/);
    const b = await commerce.createCardSetup({ idempotencyKey: idem() }, { authData: W.family });
    expect(b.customerRef).toBe(a.customerRef);
    expect(b.setupIntentRef).not.toBe(a.setupIntentRef);
  });

  it("the signed setup_intent.succeeded webhook saves the card once (brand / last 4 only)", async () => {
    const setup = await commerce.createCardSetup(
      { idempotencyKey: idem() },
      { authData: W.family2 },
    );
    const pm = `pm_${randomBytes(6).toString("hex")}`;
    const event = () =>
      JSON.stringify({
        id: `evt_${randomBytes(8).toString("hex")}`,
        type: "setup_intent.succeeded",
        data: {
          object: {
            id: setup.setupIntentRef,
            object: "setup_intent",
            status: "succeeded",
            payment_method: pm,
            customer: setup.customerRef,
            metadata: { tenant_id: W.tenantId, user_id: W.family2.userID },
          },
        },
      });
    const e1 = event();
    expect(await handleStripeWebhook(e1, signStripePayload(e1, SECRET), SECRET)).toMatchObject({
      outcome: "applied",
    });
    const e2 = event();
    expect(await handleStripeWebhook(e2, signStripePayload(e2, SECRET), SECRET)).toMatchObject({
      outcome: "ignored",
    });
    const { methods } = await commerce.savedPaymentMethods({ authData: W.family2 });
    expect(methods).toHaveLength(1);
    expect(methods[0]).toMatchObject({ providerRef: pm, last4: "4242", isDefault: true });
  });
});

describe("Console › Wallets", () => {
  it("lists wallets, their activity and one payer's wallet with the payer", async () => {
    const credit = await commerce.adjustWallet(
      {
        idempotencyKey: idem(),
        payerUserId: W.family2.userID,
        amountMinor: 2_500,
        source: "promo",
        reason: "Welcome credit",
      },
      { authData: W.finance },
    );
    expect(credit).toMatchObject({
      kind: "credit_grant",
      source: "promo",
      reason: "Welcome credit",
    });
    expect(credit.amount.amountMinor).toBe(2_500);
    const { wallets } = await commerce.adminWallets({ authData: W.finance });
    const row = wallets.find((x) => x.payer.userId === W.family2.userID)!;
    expect(row.balance.amountMinor).toBe(2_500);
    expect(row.usable.amountMinor).toBe(2_500);
    expect(row.grants).toBe(1);
    const { activity } = await commerce.adminWalletActivity(
      { payerUserId: W.family2.userID },
      { authData: W.finance },
    );
    expect(activity[0]?.id).toBe(credit.id);
    const one = await commerce.adminWallet(
      { payerUserId: W.family2.userID },
      { authData: W.finance },
    );
    expect(one.payer.userId).toBe(W.family2.userID);
    expect(one.balance.amountMinor).toBe(2_500);
    await expect(commerce.adminWallets({ authData: W.family })).rejects.toMatchObject({
      code: "permission_denied",
    });
  });

  it("lists payers for the order flow with the children they pay for", async () => {
    const { payers } = await commerce.adminPayers({}, { authData: W.frontDesk });
    const p = payers.find((x) => x.userId === W.family.userID)!;
    expect(p.children.map((c) => c.id)).toContain(W.athleteId);
    expect(p.walletBalance.currency).toBe("AED");
    expect(payers.some((x) => x.userId === newPublicId("user"))).toBe(false);
  });

  it("narrows payers by name / child name and caps the list (spec 054 B4)", async () => {
    const all = (await commerce.adminPayers({}, { authData: W.frontDesk })).payers;
    const p = all.find((x) => x.userId === W.family.userID)!;
    const byName = await commerce.adminPayers(
      { q: p.name.slice(0, 4).toUpperCase() },
      { authData: W.frontDesk },
    );
    expect(byName.payers.map((x) => x.userId)).toContain(W.family.userID);
    const child = p.children[0]!.name;
    const byChild = await commerce.adminPayers({ q: child }, { authData: W.frontDesk });
    expect(byChild.payers.map((x) => x.userId)).toContain(W.family.userID);
    const none = await commerce.adminPayers({ q: "zz-no-such-payer" }, { authData: W.frontDesk });
    expect(none.payers).toEqual([]);
    const one = await commerce.adminPayers({ limit: 1 }, { authData: W.frontDesk });
    expect(one.payers).toHaveLength(Math.min(1, all.length));
  });
});
