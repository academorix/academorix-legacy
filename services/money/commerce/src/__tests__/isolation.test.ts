import { withGlobal, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { commerce } from "~encore/clients";

import { idem } from "../../../../lib/testing";
import { InvoiceRow, OrderRow } from "../database/entities/entities";
import { getOrm } from "../database/orm";
import { makeWorld, type World } from "./test-world";

describe("commerce isolation", () => {
  let A: World;
  let B: World;
  let orderA: { id: string; invoiceId: string };
  let refundA: string;

  beforeAll(async () => {
    A = await makeWorld("ca");
    B = await makeWorld("cb");
    const p = await commerce.upsertProduct(
      {
        idempotencyKey: idem(),
        kind: "event",
        name: "Gala entry",
        description: "",
        priceMinor: 6_000,
        currency: "AED",
        returnWindowDays: null,
        variants: [],
        sessions: null,
        active: true,
      },
      { authData: A.owner },
    );
    const o = await commerce.createOrderEndpoint(
      {
        idempotencyKey: idem(),
        payerUserId: A.family.userID,
        scopeId: A.dubai.id,
        lines: [{ productId: p.id, quantity: 1 }],
        submit: true,
      },
      { authData: A.owner },
    );
    orderA = { id: o.id, invoiceId: o.invoiceId! };
    await commerce.recordDeskPayment(
      { idempotencyKey: idem(), id: o.id, method: "cash", reference: "C-1" },
      { authData: A.frontDesk },
    );
    refundA = (
      await commerce.issueRefund(
        {
          idempotencyKey: idem(),
          orderId: o.id,
          amountMinor: 1_000,
          destination: "wallet",
          reason: "goodwill",
          note: "",
        },
        { authData: A.finance },
      )
    ).id;
  });

  it("list: B's staff see none of A's orders, refunds or invoices", async () => {
    expect(
      (await commerce.adminOrders({}, { authData: B.owner })).orders.map((o) => o.id),
    ).not.toContain(orderA.id);
    expect(
      (await commerce.adminRefunds({}, { authData: B.owner })).refunds.map((r) => r.id),
    ).not.toContain(refundA);
    expect(
      (await commerce.adminInvoices({}, { authData: B.owner })).invoices.map((i) => i.id),
    ).not.toContain(orderA.invoiceId);
  });

  it("one invoice by id: staff of the same academy read it, another academy and families do not (CN-21b)", async () => {
    const row = await commerce.adminInvoice({ id: orderA.invoiceId }, { authData: A.finance });
    expect(row.id).toBe(orderA.invoiceId);
    // A family's invoice is not a walk-in sale (the flag is only for the academy's walk-in payer, CN-21a).
    expect(row.walkIn).toBe(false);
    // The desk may read an invoice under a scope where it may take a payment.
    expect(
      (await commerce.adminInvoice({ id: orderA.invoiceId }, { authData: A.frontDesk })).id,
    ).toBe(orderA.invoiceId);
    // Another academy's staff answer not found, never a hint that it exists.
    await expect(
      commerce.adminInvoice({ id: orderA.invoiceId }, { authData: B.owner }),
    ).rejects.toMatchObject({ code: "not_found" });
    // A string that is not an invoice id is the same answer.
    await expect(
      commerce.adminInvoice({ id: "not-an-invoice" }, { authData: A.finance }),
    ).rejects.toMatchObject({ code: "not_found" });
    // A family member holds neither permission.
    await expect(
      commerce.adminInvoice({ id: orderA.invoiceId }, { authData: A.family }),
    ).rejects.toMatchObject({ code: "permission_denied" });
  });

  it("desk: lists one payer's invoices without finance.manage, never another academy's", async () => {
    const mine = await commerce.adminInvoices(
      { payerUserId: A.family.userID },
      { authData: A.frontDesk },
    );
    expect(mine.invoices.map((i) => i.id)).toContain(orderA.invoiceId);
    expect(mine.invoices.every((i) => i.payerUserId === A.family.userID)).toBe(true);
    // Without a payer filter the desk can't browse the invoice list.
    await expect(commerce.adminInvoices({}, { authData: A.frontDesk })).rejects.toMatchObject({
      code: "permission_denied",
    });
    // A's payer id sent to B (tenant from the session) answers nothing.
    expect(
      (await commerce.adminInvoices({ payerUserId: A.family.userID }, { authData: B.frontDesk }))
        .invoices,
    ).toEqual([]);
    expect(
      (await commerce.adminPayers({ q: "" }, { authData: B.frontDesk })).payers.map(
        (p) => p.userId,
      ),
    ).not.toContain(A.family.userID);
    // A family member holds neither permission.
    await expect(
      commerce.adminInvoices({ payerUserId: A.family.userID }, { authData: A.family }),
    ).rejects.toMatchObject({ code: "permission_denied" });
  });

  it("get: B reading A's order / invoice is not_found", async () => {
    await expect(
      commerce.adminOrder({ id: orderA.id }, { authData: B.owner }),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(
      commerce.invoice({ id: orderA.invoiceId }, { authData: B.family }),
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("update: B moving / paying / refunding A's order is not_found", async () => {
    const t = await commerce.transitionOrders(
      { idempotencyKey: idem(), orderIds: [orderA.id], to: "fulfilled" },
      { authData: B.owner },
    );
    expect(t.failed[0]?.message).toMatch(/not found/);
    await expect(
      commerce.issueRefund(
        {
          idempotencyKey: idem(),
          orderId: orderA.id,
          amountMinor: 100,
          destination: "wallet",
          reason: "other",
          note: "",
        },
        { authData: B.finance },
      ),
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("delete (decide): B deciding A's refund is not_found", async () => {
    const r = await commerce.decideRefunds(
      { idempotencyKey: idem(), refundIds: [refundA], approve: false },
      { authData: B.owner },
    );
    expect(r.failed[0]?.message).toMatch(/not found/);
  });

  it("B's wallet / ledger holds none of A's money", async () => {
    const s = await commerce.adminLedgerSummary({ authData: B.finance });
    expect(s.summaries).toEqual([]);
  });

  it("pilot billing: B can't void / remind / record a payment on A's invoice, or read it", async () => {
    const v = await commerce.voidInvoices(
      { idempotencyKey: idem(), invoiceIds: [orderA.invoiceId], reason: "x" },
      { authData: B.finance },
    );
    expect(v.failed[0]?.message).toMatch(/not found/);
    const r = await commerce.remindInvoices(
      { idempotencyKey: idem(), invoiceIds: [orderA.invoiceId] },
      { authData: B.finance },
    );
    expect(r.failed[0]?.message).toMatch(/not found/);
    await expect(
      commerce.recordInvoicePayment(
        {
          idempotencyKey: idem(),
          id: orderA.invoiceId,
          method: "transfer",
          amountMinor: 100,
          reference: "X",
        },
        { authData: B.finance },
      ),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(
      commerce.familyInvoice({ id: orderA.invoiceId }, { authData: B.family }),
    ).rejects.toMatchObject({ code: "not_found" });
    expect((await commerce.familyBilling({ authData: B.family })).openInvoices).toEqual([]);
    expect(
      (await commerce.adminWallets({ authData: B.finance })).wallets.map((w) => w.payer.userId),
    ).not.toContain(A.family.userID);
    expect(
      (await commerce.adminPayers({}, { authData: B.owner })).payers.map((p) => p.userId),
    ).not.toContain(A.family.userID);
    expect((await commerce.adminMemberships({}, { authData: B.owner })).rows).toEqual([]);
  });

  it("stripe_customers is tenant-isolated (RLS) and fail-closed", async () => {
    await commerce.createCardSetup({ idempotencyKey: idem() }, { authData: A.family });
    const orm = await getOrm();
    const count = (w: World) =>
      withTenant(orm, w.owner, (em) =>
        em.execute<{ n: string }[]>(`SELECT COUNT(*)::text AS n FROM stripe_customers`),
      );
    expect(Number((await count(A))[0]!.n)).toBe(1);
    expect(Number((await count(B))[0]!.n)).toBe(0);
    const bare = await withGlobal(orm, (em) =>
      em.execute<{ n: string }[]>(`SELECT COUNT(*)::text AS n FROM stripe_customers`),
    );
    expect(Number(bare[0]!.n)).toBe(0);
  });

  it("direct charges: one Stripe Customer per payer × account, from A's own account row only", async () => {
    const orm = await getOrm();
    // A's connected account takes charges (as the signed account.updated would leave it).
    await withTenant(orm, A.owner, (em) =>
      em.execute(
        `INSERT INTO connect_accounts (tenant_id, account_ref, country, charges_enabled,
           payouts_enabled, details_submitted, currently_due, created_at, updated_at)
         VALUES (NULLIF(current_setting('app.tenant_id', true), '')::uuid, 'acct_isoA0001', 'AE',
           true, true, true, '{}', now(), now())`,
      ),
    );
    const a = await commerce.createCardSetup({ idempotencyKey: idem() }, { authData: A.family });
    expect(a.stripeAccountId).toBe("acct_isoA0001");
    const b = await commerce.createCardSetup({ idempotencyKey: idem() }, { authData: B.family });
    expect(b.stripeAccountId).toBeNull();
    expect(b.customerRef).not.toBe(a.customerRef);
    const refs = (w: World) =>
      withTenant(orm, w.owner, (em) =>
        em.execute<{ account_ref: string }[]>(
          `SELECT account_ref FROM stripe_customers ORDER BY account_ref`,
        ),
      );
    expect((await refs(A)).map((r) => r.account_ref)).toEqual(["", "acct_isoA0001"]);
    expect((await refs(B)).map((r) => r.account_ref)).toEqual([""]);
  });

  it("RLS fail-closed: a query without withTenant sees zero rows", async () => {
    const orm = await getOrm();
    const n = await withGlobal(orm, (em) =>
      em.execute<{ n: string }[]>(
        `SELECT (SELECT COUNT(*) FROM orders) + (SELECT COUNT(*) FROM ledger_entries) + (SELECT COUNT(*) FROM invoices) AS n`,
      ),
    );
    expect(Number(n[0]!.n)).toBe(0);
    const inA = await withTenant(orm, A.owner, (em) => em.count(OrderRow, {}));
    expect(inA).toBeGreaterThan(0);
  });

  it("an ORM query outside withTenant is refused", async () => {
    const orm = await getOrm();
    await expect(orm.em.fork().find(InvoiceRow, {})).rejects.toThrow(/tenant/);
  });

  it("finance alerts: B's staff can't list, read, resolve or touch A's alerts", async () => {
    // A cash refund books an alert (refund_payout_due) for A.
    await commerce.issueRefund(
      {
        idempotencyKey: idem(),
        orderId: orderA.id,
        amountMinor: 500,
        destination: "cash",
        reason: "goodwill",
        note: "",
      },
      { authData: A.finance },
    );
    const mine = (await commerce.financeAlerts({ authData: A.finance })).alerts.find(
      (x) => x.kind === "refund_payout_due",
    );
    expect(mine).toBeTruthy();
    expect(
      (await commerce.financeAlerts({ authData: B.finance })).alerts.map((x) => x.id),
    ).not.toContain(mine!.id);
    await expect(
      commerce.resolveFinanceAlert(
        { idempotencyKey: idem(), id: mine!.id, resolution: "not yours to close" },
        { authData: B.finance },
      ),
    ).rejects.toMatchObject({ code: "not_found" });
    const orm = await getOrm();
    const seen = await withTenant(orm, B.owner, (em) =>
      em.execute<{ n: string }[]>(`SELECT COUNT(*)::text AS n FROM finance_alerts`),
    );
    expect(seen[0]!.n).toBe("0");
    const touched = await withTenant(orm, B.owner, (em) =>
      em.execute<{ id: string }[]>(
        `UPDATE finance_alerts SET resolved_at = now() RETURNING id::text AS id`,
      ),
    );
    expect(touched).toHaveLength(0);
    expect((await commerce.financeAlerts({ authData: A.family }).catch((e) => e)).code).toBe(
      "permission_denied",
    );
  }, 120_000);
});

describe("commerce search", () => {
  it("finds an order by number for permitted staff only, never across tenants", async () => {
    const A = await makeWorld("cs-a");
    const B = await makeWorld("cs-b");
    const p = await commerce.upsertProduct(
      {
        idempotencyKey: idem(),
        kind: "event",
        name: "Search gala",
        description: "",
        priceMinor: 1_000,
        currency: "AED",
        returnWindowDays: null,
        variants: [],
        sessions: null,
        active: true,
      },
      { authData: A.owner },
    );
    const o = await commerce.createOrderEndpoint(
      {
        idempotencyKey: idem(),
        payerUserId: A.family.userID,
        scopeId: A.dubai.id,
        lines: [{ productId: p.id, quantity: 1 }],
        submit: true,
      },
      { authData: A.owner },
    );
    const q = o.number;
    const hits = (await commerce.searchCommerce({ q }, { authData: A.owner })).items;
    expect(hits.some((h) => h.kind === "order" && h.id === o.id)).toBe(true);
    expect((await commerce.searchCommerce({ q }, { authData: B.owner })).items).toEqual([]);
    expect((await commerce.searchCommerce({ q }, { authData: A.family })).items).toEqual([]);
    await expect(commerce.searchCommerce({ q: "a" }, { authData: A.owner })).rejects.toMatchObject({
      code: "invalid_argument",
    });
  }, 120_000);
});
