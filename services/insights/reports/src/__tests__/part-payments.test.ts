import { beforeAll, describe, expect, it } from "vitest";
import { reports } from "~encore/clients";

import { newPublicId } from "@academorix/db";

import { isoDay, reportsWorld, type ReportsWorld } from "./test-world";

/*
 * ACA-2010: a part payment moves "Collected" by what it brought in, dated by that payment, and the
 * events may arrive in any order (Pub/Sub is at-least-once and unordered). Money is integer minor
 * units. The commerce side (every payment publishes `invoice-changed`) is part-payment-event.test.ts.
 */

let w: ReportsWorld;
beforeAll(async () => {
  w = await reportsWorld("rptpp");
});

const day = (daysAgo: number) => new Date(Date.now() - daysAgo * 86_400_000).toISOString();

/** An AED 500.00 invoice's events, as commerce publishes them. */
const invoiceEvents = (dueOn = isoDay(-10)) => {
  const invoiceId = newPublicId("invoice");
  const base = (dedupeKey: string, kind: string, due: number, at: string, paid?: number) =>
    ({
      version: 1 as const,
      dedupeKey: `${invoiceId}:${dedupeKey}`,
      tenantId: w.tenantId,
      kind: kind as "issued",
      invoiceId,
      number: "INV-PP-1",
      payerUserId: w.payerUserId,
      athleteId: w.marina.athletes[0]!,
      scopePath: w.branch1.path,
      total: { amountMinor: 50_000, currency: "AED" },
      amountDue: { amountMinor: due, currency: "AED" },
      ...(paid ? { paid: { amountMinor: paid, currency: "AED" } } : {}),
      dueOn,
      dayOffset: 0,
      occurredAt: at,
    }) satisfies Parameters<typeof reports.ingestInvoice>[0];
  return {
    issued: base("issued", "issued", 50_000, day(45)),
    // 100.00 forty days ago (last month), 150.00 today, then the last 250.00 today.
    part1: base("p1", "payment_received", 40_000, day(40), 10_000),
    part2: base("p2", "payment_received", 25_000, day(0), 15_000),
    final: base("final", "paid", 0, day(0), 25_000),
  };
};

const collectedNow = async () =>
  (await reports.financeStats({}, { authData: w.finance })).collected.value ?? 0;

describe("part payments reach Collected", () => {
  it("each payment adds what it brought in, in the month it was paid", async () => {
    const e = invoiceEvents();
    const before = await collectedNow();
    await reports.ingestInvoice(e.issued);
    expect(await collectedNow()).toBe(before);
    await reports.ingestInvoice(e.part1); // last month: not this month's figure
    expect(await collectedNow()).toBe(before);
    await reports.ingestInvoice(e.part2);
    expect(await collectedNow()).toBe(before + 15_000);
    await reports.ingestInvoice(e.final);
    // 250.00 more today; the 100.00 stays in last month, never lumped into the final payment.
    expect(await collectedNow()).toBe(before + 40_000);
  });

  it("the same events in the reverse order give the same figure, and a redelivery counts once", async () => {
    const e = invoiceEvents();
    const before = await collectedNow();
    await reports.ingestInvoice(e.final);
    await reports.ingestInvoice(e.part2);
    await reports.ingestInvoice(e.part1);
    await reports.ingestInvoice(e.issued);
    expect(await collectedNow()).toBe(before + 40_000);
    // At-least-once delivery: every event again changes nothing.
    for (const m of [e.issued, e.part1, e.part2, e.final]) await reports.ingestInvoice(m);
    expect(await collectedNow()).toBe(before + 40_000);
  });

  it("a late part payment does not reopen an invoice the last payment settled", async () => {
    // Past its due date, so an open balance would show in the ageing.
    const e = invoiceEvents(isoDay(20));
    const ageing = async () =>
      (await reports.financeStats({}, { authData: w.finance })).ageing.reduce(
        (n, b) => n + b.amountMinor,
        0,
      );
    const before = await ageing();
    await reports.ingestInvoice(e.issued);
    expect(await ageing()).toBe(before + 50_000);
    await reports.ingestInvoice(e.final);
    expect(await ageing()).toBe(before);
    await reports.ingestInvoice(e.part1); // late: its amount due (400.00) is stale
    expect(await ageing()).toBe(before);
  });
});

describe("part payments in a second currency", () => {
  it("each payment books its own frozen reporting amount, in any order", async () => {
    const x = await reportsWorld("rptppf");
    const invoiceId = newPublicId("invoice");
    const fx = { currency: "AED", rate: 0.97933333, source: "ecb", fetchedAt: isoDay(1) };
    // 500.00 SAR frozen at 489.67 AED; 200.00 SAR in (195.87 AED), then 300.00 SAR (293.80 AED).
    const ev = (
      key: string,
      kind: "issued" | "payment_received" | "paid",
      due: number,
      dueAed: number,
      paid?: [number, number],
    ) =>
      reports.ingestInvoice({
        version: 1,
        dedupeKey: `${invoiceId}:${key}`,
        tenantId: x.tenantId,
        kind,
        invoiceId,
        number: "INV-PP-FX",
        payerUserId: x.payerUserId,
        athleteId: x.marina.athletes[0]!,
        scopePath: x.branch2.path,
        total: { amountMinor: 50_000, currency: "SAR" },
        amountDue: { amountMinor: due, currency: "SAR" },
        ...(paid ? { paid: { amountMinor: paid[0], currency: "SAR" } } : {}),
        dueOn: isoDay(-10),
        dayOffset: 0,
        reporting: {
          ...fx,
          totalMinor: 48_967,
          amountDueMinor: dueAed,
          ...(paid ? { paidMinor: paid[1] } : {}),
        },
        occurredAt: new Date().toISOString(),
      });
    await ev("final", "paid", 0, 0, [30_000, 29_380]);
    await ev("p1", "payment_received", 30_000, 29_380, [20_000, 19_587]);
    await ev("issued", "issued", 50_000, 48_967);
    const f = await reports.financeStats({}, { authData: x.finance });
    expect(f.convertedCurrencies).toEqual([
      {
        currency: "SAR",
        invoicedMinor: 50_000,
        invoicedReportingMinor: 48_967,
        collectedMinor: 50_000,
        collectedReportingMinor: 48_967,
      },
    ]);
  });
});
