import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { ERROR_CODE_FIELD } from "@academorix/domain";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { commerce, config } from "~encore/clients";

import type { AuthData } from "../../../../../../platform/service-kit/auth-data";
import { authAs, idem } from "../../../../../../platform/service-kit/testing";
import { flagStoreUnreachableForTest } from "../../../../../../platform/config/src/modules/flags/services/store.service";
import { moneyGate } from "../functions/gate.function";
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

  it("a link never outlives `linkExpiresBy`; one already passed is refused and creates nothing", async () => {
    const o = { authData: W.owner };
    const by = new Date(Date.now() + 2 * 86_400_000).toISOString();
    const ref = `hire-quote:x${idem()}`;
    const capped = await commerce.createGuestInvoice(base(ref, { linkExpiresBy: by }), o);
    expect(new Date(capped.expiresAt).getTime()).toBeLessThanOrEqual(Date.parse(by));
    expect(new Date(capped.expiresAt).getTime()).toBeGreaterThan(Date.now());
    // a later bound than the setting leaves the setting's life
    const far = await commerce.createGuestInvoice(
      base(`hire-quote:y${idem()}`, {
        linkExpiresBy: new Date(Date.now() + 400 * 86_400_000).toISOString(),
      }),
      o,
    );
    expect(new Date(far.expiresAt).getTime()).toBeGreaterThan(Date.parse(by));
    const late = `hire-quote:z${idem()}`;
    expect(
      await code(
        commerce.createGuestInvoice(
          base(late, { linkExpiresBy: new Date(Date.now() - 60_000).toISOString() }),
          o,
        ),
      ),
    ).toBe("failed_precondition");
    expect(await code(commerce.createGuestInvoice(base(late, { linkExpiresBy: "soon" }), o))).toBe(
      "invalid_argument",
    );
    // nothing was made for the refused ref: voiding it finds nothing
    expect(
      (await commerce.voidGuestInvoice({ externalRef: late, reason: "Quote expired" }, o)).voided,
    ).toBe(false);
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

/*
 * The money module gate (owner decision D2, ACA-1712): a guest invoice is an order and an online card payment, so
 * with the academy's `payments` module off both creates refuse with `money_module_off` before any other work and
 * create nothing; the public hire page (no session) is answered from the academy's own switch. The void of an unpaid
 * invoice made while the module was on still works. An unreadable flag store counts as off.
 */
describe("the money module gate (D2)", () => {
  const OFF = "money_module_off";
  const operator: AuthData = {
    ...authAs({ tenantID: null, operator: true }),
    secondFactor: "totp",
  };
  let G: World;

  async function setPayments(tenantId: string, value: boolean | null) {
    await config.setFlagOverride(
      {
        idempotencyKey: idem(),
        layer: "tenant",
        tenantId,
        key: "payments",
        value,
        reason: "guest invoice gate test",
      },
      { authData: operator },
    );
    moneyGate.reset();
  }

  /** The stable code of a refusal, or `ok`, or the transport code of any other error. */
  const stable = (p: Promise<unknown>) =>
    p.then(
      () => "ok",
      (e: { code?: string; details?: { fields?: { field: string; message: string }[] } }) =>
        e.details?.fields?.find((f) => f.field === ERROR_CODE_FIELD)?.message ??
        e.code ??
        `unknown: ${String(e)}`,
    );

  const asUser = (authData: AuthData) => ({ authData });
  const ours = (ref: string, over: Record<string, unknown> = {}) =>
    base(ref, { scopeId: G.dubai.id, ...over });
  const ordersFor = async (ref: string) =>
    withTenant(await getOrm(), G.owner, (em) =>
      em.execute<{ n: number }[]>(`SELECT count(*)::int AS n FROM orders WHERE external_ref = ?`, [
        ref,
      ]),
    );

  beforeAll(async () => {
    G = await makeWorld("gstgate");
  });

  afterAll(async () => {
    flagStoreUnreachableForTest(false);
    await setPayments(G.tenantId, null);
  });

  it("with payments off, the signed-in create refuses money_module_off for every role and creates nothing", async () => {
    await setPayments(G.tenantId, false);
    const ref = `hire-quote:g${idem()}`;
    for (const who of [G.owner, G.admin, G.finance, G.frontDesk])
      expect(await stable(commerce.createGuestInvoice(ours(ref), asUser(who)))).toBe(OFF);
    expect(await ordersFor(ref)).toEqual([{ n: 0 }]);
  });

  it("with payments off, the public hire page's create refuses too, with no session, and creates nothing", async () => {
    await setPayments(G.tenantId, false);
    const ref = `hire-quote:p${idem()}`;
    expect(
      await stable(commerce.createGuestInvoiceForTenant({ tenantId: G.tenantId, ...ours(ref) })),
    ).toBe(OFF);
    expect(await ordersFor(ref)).toEqual([{ n: 0 }]);
    expect(await moneyGate.moduleOnForAcademy("payments", G.tenantId)).toBe(false);
  });

  it("the gate comes first: a malformed request is refused by the gate, not by the input checks", async () => {
    await setPayments(G.tenantId, false);
    expect(await stable(commerce.createGuestInvoice(ours("quote:1234"), asUser(G.owner)))).toBe(
      OFF,
    );
    expect(
      await stable(
        commerce.createGuestInvoiceForTenant({ tenantId: G.tenantId, ...ours("quote:1234") }),
      ),
    ).toBe(OFF);
  });

  it("names the reason in words a person can act on", async () => {
    await setPayments(G.tenantId, false);
    await expect(
      commerce.createGuestInvoiceForTenant({
        tenantId: G.tenantId,
        ...ours(`hire-quote:w${idem()}`),
      }),
    ).rejects.toMatchObject({
      code: "failed_precondition",
      message: expect.stringMatching(/aren't switched on/),
    });
  });

  it("an unpaid guest invoice made while payments was on can still be voided once it is off", async () => {
    await setPayments(G.tenantId, true);
    const ref = `hire-quote:o${idem()}`;
    const g = await commerce.createGuestInvoice(ours(ref), asUser(G.owner));
    expect(g.totalMinor).toBe(21_000);
    await setPayments(G.tenantId, false);
    const r = await commerce.voidGuestInvoice(
      { externalRef: ref, reason: "Module switched off" },
      asUser(G.owner),
    );
    expect(r.voided).toBe(true);
  });

  it("each academy is answered by its own switch", async () => {
    await setPayments(G.tenantId, false);
    const H = await makeWorld("gstgate2");
    await setPayments(H.tenantId, true);
    try {
      const h = await commerce.createGuestInvoiceForTenant({
        tenantId: H.tenantId,
        ...base(`hire-quote:h${idem()}`, { scopeId: H.dubai.id }),
      });
      expect(h.totalMinor).toBe(21_000);
      expect(
        await stable(
          commerce.createGuestInvoiceForTenant({
            tenantId: G.tenantId,
            ...ours(`hire-quote:k${idem()}`),
          }),
        ),
      ).toBe(OFF);
    } finally {
      await setPayments(H.tenantId, null);
    }
  });

  it("with payments on, both creates answer and make one invoice for the ref", async () => {
    await setPayments(G.tenantId, true);
    const ref = `hire-quote:n${idem()}`;
    const viaPage = await commerce.createGuestInvoiceForTenant({
      tenantId: G.tenantId,
      ...ours(ref),
    });
    expect(viaPage.totalMinor).toBe(21_000);
    const viaManager = await commerce.createGuestInvoice(ours(ref), asUser(G.owner));
    expect(viaManager.invoiceId).toBe(viaPage.invoiceId);
    expect(await ordersFor(ref)).toEqual([{ n: 1 }]);
    expect(await moneyGate.moduleOnForAcademy("payments", G.tenantId)).toBe(true);
  });

  it("an unreadable flag store never means off: with nothing known, the default (on) answers", async () => {
    await setPayments(G.tenantId, null);
    moneyGate.reset();
    // The gate has read the kill switch (clear) once, for an academy no test asks about, as a
    // running instance has: one that never read it refuses while config is down (next test).
    expect(await moneyGate.moduleOnForAcademy("payments", newPublicId("tenant"))).toBe(true);
    flagStoreUnreachableForTest(true);
    try {
      const ref = `hire-quote:u${idem()}`;
      expect(await stable(commerce.createGuestInvoice(ours(ref), asUser(G.owner)))).not.toBe(OFF);
      expect(
        await stable(commerce.createGuestInvoiceForTenant({ tenantId: G.tenantId, ...ours(ref) })),
      ).not.toBe(OFF);
      expect(await moneyGate.moduleOnForAcademy("payments", G.tenantId)).toBe(true);
    } finally {
      flagStoreUnreachableForTest(false);
      moneyGate.reset();
    }
  });

  it("an instance that never read the kill switch refuses while config is down (fails closed)", async () => {
    await setPayments(G.tenantId, null);
    flagStoreUnreachableForTest(true);
    try {
      moneyGate.reset();
      const ref = `hire-quote:k${idem()}`;
      expect(
        await stable(commerce.createGuestInvoiceForTenant({ tenantId: G.tenantId, ...ours(ref) })),
      ).toBe(OFF);
      expect(await ordersFor(ref)).toEqual([{ n: 0 }]);
    } finally {
      flagStoreUnreachableForTest(false);
      moneyGate.reset();
    }
  });

  it("an academy's stored OFF holds through an unreadable store (its last-known answer), and only its own", async () => {
    await setPayments(G.tenantId, false);
    // The store answers once (the academy's own answer): off, now the last-known answer.
    expect(await moneyGate.moduleOnForAcademy("payments", G.tenantId)).toBe(false);
    flagStoreUnreachableForTest(true);
    try {
      // The owner's answer was never cached: config is asked, can't answer, and the last-known
      // answer for the academy (off) refuses.
      const ref = `hire-quote:l${idem()}`;
      expect(await stable(commerce.createGuestInvoice(ours(ref), asUser(G.owner)))).toBe(OFF);
      expect(await ordersFor(ref)).toEqual([{ n: 0 }]);
      // Another academy knows nothing of G's answer: its default (on).
      expect(await moneyGate.moduleOnForAcademy("payments", newPublicId("tenant"))).toBe(true);
    } finally {
      flagStoreUnreachableForTest(false);
      await setPayments(G.tenantId, null);
    }
    // Readable again: the development default (on) answers.
    const ok = await commerce.createGuestInvoice(ours(`hire-quote:r${idem()}`), asUser(G.owner));
    expect(ok.totalMinor).toBe(21_000);
  });
});
