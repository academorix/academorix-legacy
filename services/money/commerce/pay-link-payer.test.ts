import { beforeAll, describe, expect, it } from "vitest";
import { commerce, settings } from "~encore/clients";

import { idem } from "../../lib/testing";
import { makeWorld, type World } from "./test-world";

/*
 * The payer's own pay link (`POST /commerce/invoices/:id/pay-link`): only that invoice's payer,
 * a payable invoice, an academy that takes cards; a staff link survives a payer mint; a few per
 * hour. Needs the Encore test environment. No secrets (the fake provider; tokens are random).
 */

let A: World;
let B: World;
let kit: string;

beforeAll(async () => {
  A = await makeWorld("ppa");
  B = await makeWorld("ppb");
  kit = (
    await commerce.upsertProduct(
      {
        idempotencyKey: idem(),
        kind: "kit",
        name: "Home kit",
        description: "Shirt",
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

const open = async () =>
  (
    await commerce.createOrderEndpoint(
      {
        idempotencyKey: idem(),
        payerUserId: A.family.userID,
        scopeId: A.dubai.id,
        lines: [{ productId: kit, quantity: 1 }],
        submit: true,
      },
      { authData: A.owner },
    )
  ).invoiceId!;

const mint = (id: string, who = A.family) =>
  commerce.createMyInvoicePayLink({ idempotencyKey: idem(), id }, { authData: who });
// ACA-2952 u5: the pay link carries its token in the fragment (`/pay#token=…`).
const tokenOf = (url: string) => new URLSearchParams(new URL(url).hash.slice(1)).get("token")!;

describe("a payer's own pay link", () => {
  it("the payer gets a working link once; the replayed key is refused (the URL is never stored)", async () => {
    const id = await open();
    const key = idem();
    const link = await commerce.createMyInvoicePayLink(
      { idempotencyKey: key, id },
      { authData: A.family },
    );
    expect(link.url).toMatch(/\/pay\/[A-Za-z0-9_-]{43}$/);
    expect(Date.parse(link.expiresAt)).toBeGreaterThan(Date.now());
    expect((await commerce.payLinkView({ token: tokenOf(link.url) })).amountDue.amountMinor).toBe(
      18_900,
    );
    await expect(
      commerce.createMyInvoicePayLink({ idempotencyKey: key, id }, { authData: A.family }),
    ).rejects.toMatchObject({ code: "failed_precondition" });
  });

  it("a co-guardian who is not the payer, another member, and another academy get not_found", async () => {
    const id = await open();
    await expect(mint(id, A.family2)).rejects.toMatchObject({ code: "not_found" });
    await expect(mint(id, B.family)).rejects.toMatchObject({ code: "not_found" });
    await expect(mint(id, B.owner)).rejects.toMatchObject({ code: "not_found" });
  });

  it("an invoice that is not payable is refused", async () => {
    const id = await open();
    await commerce.recordInvoicePayment(
      { idempotencyKey: idem(), id, method: "cash", amountMinor: 18_900, reference: "R-1" },
      { authData: A.finance },
    );
    await expect(mint(id)).rejects.toMatchObject({ code: "failed_precondition" });
  });

  it("an academy that switched payment links off is refused with a stable precondition", async () => {
    const C = await makeWorld("ppc");
    await settings.putValue(
      {
        idempotencyKey: idem(),
        scope: "tenant",
        key: "payments.methods",
        value: ["wallet", "cash", "bankTransfer"],
      },
      { authData: C.owner },
    );
    const p = await commerce.upsertProduct(
      {
        idempotencyKey: idem(),
        kind: "kit",
        name: "Kit",
        description: "x",
        priceMinor: 1_000,
        currency: "AED",
        returnWindowDays: null,
        variants: [],
        sessions: null,
        active: true,
      },
      { authData: C.owner },
    );
    const o = await commerce.createOrderEndpoint(
      {
        idempotencyKey: idem(),
        payerUserId: C.family.userID,
        scopeId: C.dubai.id,
        lines: [{ productId: p.id, quantity: 1 }],
        submit: true,
      },
      { authData: C.owner },
    );
    await expect(
      commerce.createMyInvoicePayLink(
        { idempotencyKey: idem(), id: o.invoiceId! },
        { authData: C.family },
      ),
    ).rejects.toMatchObject({ code: "failed_precondition" });
  });

  it("a payer mint revokes the payer's own earlier link only; a link staff sent survives", async () => {
    const id = await open();
    const staff = await commerce.createInvoicePaymentLink(
      { idempotencyKey: idem(), id },
      { authData: A.finance },
    );
    const first = await mint(id);
    const second = await mint(id);
    await expect(commerce.payLinkView({ token: tokenOf(first.url) })).rejects.toMatchObject({
      code: "not_found",
    });
    expect((await commerce.payLinkView({ token: tokenOf(second.url) })).invoiceNumber).toBeTruthy();
    expect((await commerce.payLinkView({ token: tokenOf(staff.url) })).invoiceNumber).toBeTruthy();
  });

  it("is rate limited per invoice (three an hour)", async () => {
    const id = await open();
    await mint(id);
    await mint(id);
    await mint(id);
    await expect(mint(id)).rejects.toMatchObject({ code: "resource_exhausted" });
  });
});
