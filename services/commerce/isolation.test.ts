import { withGlobal, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { commerce } from "~encore/clients";

import { idem } from "../lib/testing";
import { InvoiceRow, OrderRow } from "./entities";
import { getOrm } from "./orm";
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
});
