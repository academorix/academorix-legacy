import { describe, expect, it } from "vitest";
import { reports } from "~encore/clients";

import { newPublicId } from "@academorix/db";

import { onRefundChanged } from "../listeners/subscriptions.listener";
import { isoDay, reportsWorld } from "../../../__tests__/test-world";

/*
 * commerce's FX backfill (row 2.48) pushes the conversions it froze later for movements that had
 * none. The read model takes them only for rows still unconverted; a frozen row is never changed.
 */

describe("FX backfill sync (row 2.48)", () => {
  it("adds a backfilled SAR invoice, its collection and a refund into the AED totals", async () => {
    const x = await reportsWorld("rptbf");
    const invoiceId = newPublicId("invoice");
    const refundId = newPublicId("refund");
    const sar = (kind: "issued" | "paid", due: number) =>
      reports.ingestInvoice({
        version: 1,
        dedupeKey: `bf:${invoiceId}:${kind}`,
        tenantId: x.tenantId,
        kind,
        invoiceId,
        number: "INV-SAR-BF",
        payerUserId: x.payerUserId,
        athleteId: x.marina.athletes[0]!,
        scopePath: x.branch2.path,
        total: { amountMinor: 50_000, currency: "SAR" },
        amountDue: { amountMinor: due, currency: "SAR" },
        dueOn: isoDay(10),
        dayOffset: 0,
        reporting: null, // written before conversion existed
        occurredAt: new Date().toISOString(),
      });
    await sar("issued", 50_000);
    await sar("paid", 20_000);
    await onRefundChanged({
      version: 1,
      dedupeKey: `refund-processed:${refundId}`,
      tenantId: x.tenantId,
      kind: "processed",
      refundId,
      orderId: null,
      invoiceId,
      payerUserId: x.payerUserId,
      amount: { amountMinor: 10_000, currency: "SAR" },
      destination: "wallet",
      reporting: null,
      occurredAt: new Date().toISOString(),
    });
    const before = await reports.financeStats({}, { authData: x.finance });
    expect(before.otherCurrencies.some((c) => c.currency === "SAR")).toBe(true);

    const sync = {
      tenantId: x.tenantId,
      invoices: [
        { invoiceId, reporting: { currency: "AED", totalMinor: 48_967, amountDueMinor: 19_587 } },
      ],
      refunds: [{ refundId, reporting: { currency: "AED", amountMinor: 9_793 } }],
    };
    expect((await reports.syncFxBackfill(sync)).updated).toBe(2);

    const f = await reports.financeStats({}, { authData: x.finance });
    expect(f.invoiced.value).toBe((before.invoiced.value ?? 0) + 48_967);
    // The collection takes what the payments froze: total less the frozen due.
    expect(f.collected.value).toBe((before.collected.value ?? 0) + 29_380);
    expect(f.refunds.amountMinor.value).toBe((before.refunds.amountMinor.value ?? 0) + 9_793);
    expect(f.otherCurrencies.some((c) => c.currency === "SAR")).toBe(false);

    // A redelivery, or different numbers for a row already converted, change nothing.
    const again = {
      ...sync,
      invoices: [{ invoiceId, reporting: { currency: "AED", totalMinor: 1, amountDueMinor: 0 } }],
    };
    expect((await reports.syncFxBackfill(again)).updated).toBe(0);
    expect((await reports.financeStats({}, { authData: x.finance })).invoiced.value).toBe(
      f.invoiced.value,
    );
  });

  it("only touches the named tenant's rows", async () => {
    const x = await reportsWorld("rptbg");
    const other = await reportsWorld("rptbh");
    const invoiceId = newPublicId("invoice");
    await reports.ingestInvoice({
      version: 1,
      dedupeKey: `bg:${invoiceId}:issued`,
      tenantId: x.tenantId,
      kind: "issued",
      invoiceId,
      number: "INV-SAR-BG",
      payerUserId: x.payerUserId,
      athleteId: x.marina.athletes[0]!,
      scopePath: x.branch2.path,
      total: { amountMinor: 25_000, currency: "SAR" },
      amountDue: { amountMinor: 25_000, currency: "SAR" },
      dueOn: isoDay(10),
      dayOffset: 0,
      reporting: null,
      occurredAt: new Date().toISOString(),
    });
    const r = await reports.syncFxBackfill({
      tenantId: other.tenantId,
      invoices: [
        { invoiceId, reporting: { currency: "AED", totalMinor: 24_483, amountDueMinor: 24_483 } },
      ],
      refunds: [],
    });
    expect(r.updated).toBe(0);
  });
});
