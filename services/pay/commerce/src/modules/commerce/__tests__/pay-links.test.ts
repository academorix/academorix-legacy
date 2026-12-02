import { randomBytes } from "node:crypto";

import { withGlobal } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { commerce } from "~encore/clients";

import { authAs, idem } from "#lib/testing";
import { getOrm } from "../../../database/orm";
import {
  hashPayToken,
  linkLive,
  newPayToken,
  PAY_LINK_MOVED,
  payLinkUrl,
} from "../actions/pay-links.action";
import { signStripePayload } from "../services/stripe.service";
import { makeWorld, type World } from "../../../__tests__/test-world";
import { handleStripeWebhook } from "../actions/webhook.action";

/*
 * Hosted invoice payment links (row 2.59): a guardian without the app pays an open invoice; a
 * paid / voided / superseded link is not_found; a webhook replay posts once; another academy's
 * staff can't mint for this invoice. No secrets: the fake provider answers, the signer is per run.
 */

const SECRET = `whsec_test_${randomBytes(16).toString("hex")}`; // generated per run, never a real secret

let A: World;
let B: World;
let kit: string;

beforeAll(async () => {
  A = await makeWorld("pla");
  B = await makeWorld("plb");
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
      { authData: A.owner },
    )
  ).id;
});

async function openInvoice(): Promise<string> {
  return (await openOrder()).invoiceId;
}

async function openOrder(): Promise<{ orderId: string; invoiceId: string }> {
  const o = await commerce.createOrderEndpoint(
    {
      idempotencyKey: idem(),
      payerUserId: A.family.userID,
      scopeId: A.dubai.id,
      lines: [{ productId: kit, quantity: 1 }],
      submit: true,
    },
    { authData: A.owner },
  );
  return { orderId: o.id, invoiceId: o.invoice!.id };
}

// ACA-2952 u5: the pay link carries its token in the fragment (`/pay#token=…`).
const tokenOf = (url: string) => new URLSearchParams(new URL(url).hash.slice(1)).get("token")!;

function succeeded(providerRef: string, amount: number, invoiceId: string) {
  const body = JSON.stringify({
    id: `evt_${randomBytes(8).toString("hex")}`,
    object: "event",
    type: "payment_intent.succeeded",
    created: Math.floor(Date.now() / 1000),
    livemode: false,
    data: {
      object: {
        id: providerRef,
        object: "payment_intent",
        amount,
        currency: "aed",
        status: "succeeded",
        metadata: { tenant_id: A.tenantId, invoice_id: invoiceId },
      },
    },
  });
  return handleStripeWebhook(body, signStripePayload(body, SECRET), SECRET);
}

describe("pay-link helpers", () => {
  it("hashes, builds the site URL and checks expiry / revocation", () => {
    expect(hashPayToken("abc")).toMatch(/^[0-9a-f]{64}$/);
    // ACA-2952 u5: the token in the fragment, never the path or the query.
    expect(payLinkUrl("https://academorix.com/", "t-1")).toBe(
      "https://academorix.com/pay#token=t-1",
    );
    const u = new URL(payLinkUrl("https://academorix.com", "Ab-_x"));
    expect([u.pathname, u.search]).toEqual(["/pay", ""]);
    const now = new Date("2026-10-17T00:00:00Z");
    expect(linkLive({ revokedAt: null, expiresAt: new Date("2026-10-18T00:00:00Z") }, now)).toBe(
      true,
    );
    expect(linkLive({ revokedAt: null, expiresAt: new Date("2026-10-16T00:00:00Z") }, now)).toBe(
      false,
    );
    expect(linkLive({ revokedAt: now, expiresAt: new Date("2026-10-18T00:00:00Z") }, now)).toBe(
      false,
    );
  });

  it("mints 43-char base64url tokens that never look like an invoice id (app claims /pay/inv_*)", () => {
    for (let i = 0; i < 200; i++) {
      const t = newPayToken();
      expect(t).toMatch(/^[A-Za-z0-9_-]{43}$/);
      expect(t.startsWith("inv_")).toBe(false);
    }
  });
});

describe("hosted invoice payment link", () => {
  it("a guardian without the app pays an open invoice; replay posts once; then the link is dead", async () => {
    const invoiceId = await openInvoice();
    const link = await commerce.createInvoicePaymentLink(
      { idempotencyKey: idem(), id: invoiceId },
      { authData: A.frontDesk },
    );
    expect(link.url).toMatch(/\/pay#token=[A-Za-z0-9_-]{43}$/);
    const token = tokenOf(link.url);

    // Only the hash is stored.
    const stored = await withGlobal(await getOrm(), (em) =>
      em.execute<{ token_hash: string }[]>(
        `SELECT token_hash FROM invoice_pay_links WHERE token_hash = ?`,
        [hashPayToken(token)],
      ),
    );
    expect(stored).toHaveLength(1);

    const view = await commerce.payLinkView({ token });
    expect(view.amountDue.amountMinor).toBe(18_900);
    expect(view.academy.name).toBe("pla academy");

    const intent = await commerce.payLinkIntent({ idempotencyKey: idem(), token });
    expect(intent.clientSecret).toBeTruthy();
    expect(intent.amount.amountMinor).toBe(18_900);
    // Reloading the page reuses the open intent.
    const again = await commerce.payLinkIntent({ idempotencyKey: idem(), token });
    expect(again.clientSecret).toBe(intent.clientSecret);

    const providerRef = intent.clientSecret!.replace(/_secret_.*$/, "");
    expect(await succeeded(providerRef, 18_900, invoiceId)).toMatchObject({ outcome: "applied" });
    // A different delivery of the same intent posts nothing new.
    expect(await succeeded(providerRef, 18_900, invoiceId)).toMatchObject({ status: 200 });
    const inv = await commerce.invoice({ id: invoiceId }, { authData: A.family });
    expect(inv.status).toBe("paid");
    expect(inv.amountDue.amountMinor).toBe(0);

    await expect(commerce.payLinkView({ token })).rejects.toMatchObject({ code: "not_found" });
  });

  it("a cancelled order's link and a superseded link are not_found", async () => {
    const { orderId, invoiceId } = await openOrder();
    const first = tokenOf(
      (
        await commerce.createInvoicePaymentLink(
          { idempotencyKey: idem(), id: invoiceId },
          { authData: A.finance },
        )
      ).url,
    );
    const second = tokenOf(
      (
        await commerce.createInvoicePaymentLink(
          { idempotencyKey: idem(), id: invoiceId },
          { authData: A.finance },
        )
      ).url,
    );
    await expect(commerce.payLinkView({ token: first })).rejects.toMatchObject({
      code: "not_found",
    });
    expect((await commerce.payLinkView({ token: second })).amountDue.amountMinor).toBe(18_900);

    // An order's invoice can't be voided directly (voidInvoices refuses it): cancel the order.
    const cancelled = await commerce.transitionOrders(
      { idempotencyKey: idem(), orderIds: [orderId], to: "cancelled", note: "Raised in error" },
      { authData: A.owner },
    );
    expect(cancelled.failed).toEqual([]);
    await expect(commerce.payLinkView({ token: second })).rejects.toMatchObject({
      code: "not_found",
    });
    await expect(
      commerce.payLinkIntent({ idempotencyKey: idem(), token: second }),
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("a made-up token, a family and another academy's staff get nothing", async () => {
    await expect(
      commerce.payLinkView({ token: randomBytes(32).toString("base64url") }),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(commerce.payLinkView({ token: "short" })).rejects.toMatchObject({
      code: "not_found",
    });
    const invoiceId = await openInvoice();
    await expect(
      commerce.createInvoicePaymentLink(
        { idempotencyKey: idem(), id: invoiceId },
        { authData: A.family },
      ),
    ).rejects.toMatchObject({ code: "permission_denied" });
    await expect(
      commerce.createInvoicePaymentLink(
        { idempotencyKey: idem(), id: invoiceId },
        { authData: B.finance },
      ),
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("a replayed Idempotency-Key never returns the token again", async () => {
    const invoiceId = await openInvoice();
    const key = idem();
    await commerce.createInvoicePaymentLink(
      { idempotencyKey: key, id: invoiceId },
      {
        authData: A.finance,
      },
    );
    await expect(
      commerce.createInvoicePaymentLink(
        { idempotencyKey: key, id: invoiceId },
        {
          authData: A.finance,
        },
      ),
    ).rejects.toMatchObject({ code: "failed_precondition" });
  });
});

describe("reminder pay link (row 2.59: reminders carry the hosted link)", () => {
  const system = (w: World) => authAs({ tenantID: w.tenantId, name: "Notifications" });
  const none = { url: null, expiresAt: null };

  it("mints a live link for the payer without revoking a staff link; nothing for anyone else", async () => {
    const invoiceId = await openInvoice();
    const staffToken = tokenOf(
      (
        await commerce.createInvoicePaymentLink(
          { idempotencyKey: idem(), id: invoiceId },
          { authData: A.finance },
        )
      ).url,
    );
    const r = await commerce.reminderPayLink(
      { invoiceId, payerUserId: A.family.userID },
      { authData: system(A) },
    );
    expect(r.url).toMatch(/\/pay#token=[A-Za-z0-9_-]{43}$/);
    expect(Date.parse(r.expiresAt!)).toBeGreaterThan(Date.now());
    const view = await commerce.payLinkView({ token: tokenOf(r.url!) });
    expect(view.amountDue.amountMinor).toBe(18_900);
    // The staff link stays live alongside it.
    expect((await commerce.payLinkView({ token: staffToken })).amountDue.amountMinor).toBe(18_900);

    // Not this payer's invoice, or another academy's system caller: nothing minted.
    expect(
      await commerce.reminderPayLink(
        { invoiceId, payerUserId: A.family2.userID },
        { authData: system(A) },
      ),
    ).toEqual(none);
    expect(
      await commerce.reminderPayLink(
        { invoiceId, payerUserId: A.family.userID },
        { authData: system(B) },
      ),
    ).toEqual(none);
  });

  it("a cancelled order's invoice gets no reminder link and its earlier one dies", async () => {
    const { orderId, invoiceId } = await openOrder();
    const r = await commerce.reminderPayLink(
      { invoiceId, payerUserId: A.family.userID },
      { authData: system(A) },
    );
    await commerce.transitionOrders(
      { idempotencyKey: idem(), orderIds: [orderId], to: "cancelled", note: "Raised in error" },
      { authData: A.owner },
    );
    await expect(commerce.payLinkView({ token: tokenOf(r.url!) })).rejects.toMatchObject({
      code: "not_found",
    });
    expect(
      await commerce.reminderPayLink(
        { invoiceId, payerUserId: A.family.userID },
        { authData: system(A) },
      ),
    ).toEqual(none);
  });
});

/*
 * The legacy path rows (`GET /commerce/pay-links/:token`, `POST …/:token/intent`) are open on
 * purpose in flags.gates.ts (ACA-3064, CTO 2 Dec 2026): they never read the token, so they answer
 * the same "moved" page for a live link and a made-up one, never an invoice, and never make a
 * payment intent, whatever the module answers (`invoices` is core: the gate never closes it).
 */
describe("legacy pay-link path rows (ACA-3064)", () => {
  it("answer only 'moved' and never a payment intent, for a live link or a made-up one", async () => {
    const invoiceId = await openInvoice();
    const link = await commerce.createInvoicePaymentLink(
      { idempotencyKey: idem(), id: invoiceId },
      { authData: A.frontDesk },
    );
    const live = tokenOf(link.url);
    for (const token of [live, randomBytes(32).toString("base64url")]) {
      await expect(commerce.payLinkViewByPath({ token })).rejects.toMatchObject({
        code: "not_found",
        message: expect.stringContaining(PAY_LINK_MOVED),
      });
      await expect(
        commerce.payLinkIntentByPath({ idempotencyKey: idem(), token }),
      ).rejects.toMatchObject({
        code: "not_found",
        message: expect.stringContaining(PAY_LINK_MOVED),
      });
    }
    // The live link is untouched: the body form still answers the full amount, nothing paid.
    expect((await commerce.payLinkView({ token: live })).amountDue.amountMinor).toBe(18_900);
    const inv = await commerce.invoice({ id: invoiceId }, { authData: A.family });
    expect(inv.status).not.toBe("paid");
  });
});
