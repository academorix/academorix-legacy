import { fromPublicId, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { commerce } from "~encore/clients";

import { idem } from "../../../../../../lib/testing";
import { getOrm } from "../../../database/orm";
import { makeWorld, type World } from "../../../__tests__/test-world";

/*
 * Guest invoices (V21): an outside hirer with no account pays a hire through a pay link. The invoice is billed to the
 * walk-in payer, the total equals what the hirer accepted to the fils or nothing is created, a replay of the same
 * externalRef gives the same invoice and a fresh token, an unpaid one can be voided.
 */

let W: World;
const code = (p: Promise<unknown>) =>
  p.then(
    () => "ok",
    (e: { code?: string }) => e.code ?? `unknown: ${String(e)}`,
  );

beforeAll(async () => {
  W = await makeWorld("gst");
});

const base = (ref: string, over: Record<string, unknown> = {}) => ({
  externalRef: ref,
  payerName: "Samir Hirer",
  payerEmail: "samir.hirer@example.test",
  scopeId: W.dubai.id,
  currency: "AED",
  entry: "gross" as const,
  expectedTotalMinor: 21_000,
  lines: [{ description: "Space hire", quantity: 2, unitMinor: 10_500 }],
  ...over,
});

describe("guest invoices", () => {
  it("creates the invoice for the accepted total, and a replay returns it again with a new token", async () => {
    const ref = `hire-quote:q${idem()}`;
    const first = await commerce.createGuestInvoice(base(ref), { authData: W.owner });
    expect(first.totalMinor).toBe(21_000);
    expect(first.currency).toBe("AED");
    expect(first.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const again = await commerce.createGuestInvoice(base(ref), { authData: W.owner });
    expect(again.invoiceId).toBe(first.invoiceId);
    expect(again.token).not.toBe(first.token);
    expect(new Date(again.expiresAt).getTime()).toBeGreaterThan(Date.now());
  });

  it("refuses a total that differs from the quote and creates nothing", async () => {
    const ref = `hire-quote:d${idem()}`;
    expect(
      await code(
        commerce.createGuestInvoice(base(ref, { expectedTotalMinor: 20_999 }), {
          authData: W.owner,
        }),
      ),
    ).toBe("failed_precondition");
    // Nothing was created: the same ref with the right total now creates it.
    const ok = await commerce.createGuestInvoice(base(ref), { authData: W.owner });
    expect(ok.totalMinor).toBe(21_000);
  });

  it("refuses malformed input", async () => {
    const o = { authData: W.owner };
    expect(await code(commerce.createGuestInvoice(base("quote:1234"), o))).toBe("invalid_argument");
    expect(
      await code(
        commerce.createGuestInvoice(base(`hire-quote:e${idem()}`, { payerEmail: "nope" }), o),
      ),
    ).toBe("invalid_argument");
    expect(
      await code(commerce.createGuestInvoice(base(`hire-quote:f${idem()}`, { lines: [] }), o)),
    ).toBe("invalid_argument");
  });

  it("voids an unpaid guest invoice, and the same void again is a replay", async () => {
    const ref = `hire-quote:v${idem()}`;
    await commerce.createGuestInvoice(base(ref), { authData: W.owner });
    expect(
      (
        await commerce.voidGuestInvoice(
          { externalRef: ref, reason: "Quote replaced" },
          { authData: W.owner },
        )
      ).voided,
    ).toBe(true);
    expect(
      (
        await commerce.voidGuestInvoice(
          { externalRef: ref, reason: "Quote replaced" },
          { authData: W.owner },
        )
      ).voided,
    ).toBe(true); // the same call again is a replay of the stored answer: nothing is voided twice
  });
});

describe("a guest invoice is paid and refunded", () => {
  const paidEvents = async (invoiceId: string) =>
    withTenant(await getOrm(), W.owner, (em) =>
      em.execute<
        {
          payload: {
            externalRef: string;
            amountMinor: number;
            currency: string;
            dedupeKey: string;
          };
        }[]
      >(
        `SELECT payload FROM event_outbox WHERE topic = 'guest-invoice-paid' AND payload->>'invoiceId' = ?`,
        [invoiceId],
      ),
    );
  const orderOf = async (ref: string) =>
    (await commerce.externalOrders({ externalRefs: [ref] }, { authData: W.owner })).orders[0]!;

  it("announces `guest-invoice-paid` once when the balance reaches zero, with the ref and the amount, and not before", async () => {
    const ref = `hire-quote:p${idem()}`;
    const g = await commerce.createGuestInvoice(base(ref), { authData: W.owner });
    expect(await paidEvents(g.invoiceId)).toEqual([]);
    const o = await orderOf(ref);
    await commerce.recordDeskPayment(
      { idempotencyKey: idem(), id: o.orderId, method: "cash", reference: "R-guest-1" },
      { authData: W.frontDesk },
    );
    const ev = await paidEvents(g.invoiceId);
    expect(ev).toHaveLength(1);
    expect(ev[0]!.payload).toMatchObject({
      externalRef: ref,
      amountMinor: 21_000,
      currency: "AED",
      dedupeKey: `guest-invoice-paid:${g.invoiceId}`,
    });
    // A paid guest invoice cannot be voided (it is refunded instead).
    expect(
      await code(
        commerce.voidGuestInvoice({ externalRef: ref, reason: "x" }, { authData: W.owner }),
      ),
    ).toBe("failed_precondition");
  });

  it("refuses a refund to a wallet for a guest invoice: it goes back to the card", async () => {
    const ref = `hire-quote:r${idem()}`;
    const g = await commerce.createGuestInvoice(base(ref), { authData: W.owner });
    const o = await orderOf(ref);
    await commerce.recordDeskPayment(
      { idempotencyKey: idem(), id: o.orderId, method: "cash", reference: "R-guest-2" },
      { authData: W.frontDesk },
    );
    expect(g.invoiceId).toBeTruthy();
    expect(
      await code(
        commerce.issueRefund(
          {
            idempotencyKey: idem(),
            orderId: o.orderId,
            amountMinor: 1_000,
            destination: "wallet",
            reason: "goodwill",
            note: "Hire cancelled",
          },
          { authData: W.finance },
        ),
      ),
    ).toBe("failed_precondition");
  });
});

describe("the hirer's contact address", () => {
  const rows = async (invoiceId: string) =>
    withTenant(await getOrm(), W.owner, (em) =>
      em.execute<{ payer_email: string }[]>(
        `SELECT payer_email FROM guest_invoice_contacts WHERE invoice_id = ?`,
        [fromPublicId("invoice", invoiceId)],
      ),
    );

  it("is kept for the receipt, and deleted by the daily sweep once it is older than the retention", async () => {
    const g = await commerce.createGuestInvoice(base(`hire-quote:c${idem()}`), {
      authData: W.owner,
    });
    expect(await rows(g.invoiceId)).toEqual([{ payer_email: "samir.hirer@example.test" }]);
    // Younger than the retention (default 90 days): the sweep keeps it.
    await commerce.purgeGuestContacts();
    expect(await rows(g.invoiceId)).toHaveLength(1);
    await withTenant(await getOrm(), W.owner, (em) =>
      em.execute(
        `UPDATE guest_invoice_contacts SET created_at = now() - interval '100 days' WHERE invoice_id = ?`,
        [fromPublicId("invoice", g.invoiceId)],
      ),
    );
    await commerce.purgeGuestContacts();
    expect(await rows(g.invoiceId)).toEqual([]);
  });
});

describe("the public hire page's variant", () => {
  it("creates the same invoice with no session, only the tenant, and replays by externalRef", async () => {
    const ref = `hire-quote:t${idem()}`;
    const first = await commerce.createGuestInvoiceForTenant({
      tenantId: W.tenantId,
      ...base(ref),
    });
    expect(first.totalMinor).toBe(21_000);
    const again = await commerce.createGuestInvoiceForTenant({
      tenantId: W.tenantId,
      ...base(ref),
    });
    expect(again.invoiceId).toBe(first.invoiceId);
    // The manager's endpoint sees the same invoice for the same ref.
    const viaManager = await commerce.createGuestInvoice(base(ref), { authData: W.owner });
    expect(viaManager.invoiceId).toBe(first.invoiceId);
  });

  it("refuses a scope of another academy", async () => {
    const other = await makeWorld("gst2");
    expect(
      await code(
        commerce.createGuestInvoiceForTenant({
          tenantId: W.tenantId,
          ...base(`hire-quote:x${idem()}`, { scopeId: other.dubai.id }),
        }),
      ),
    ).not.toBe("ok");
  });
});
