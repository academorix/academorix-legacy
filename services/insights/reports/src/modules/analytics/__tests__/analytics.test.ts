import { beforeAll, describe, expect, it } from "vitest";
import { activity, reports } from "~encore/clients";

import { newPublicId } from "@academorix/db";

import type { RefundChangedV1 } from "../../../../../../money/commerce/src/infra/topics";
import { authAs, grant } from "../../../../../../lib/testing";
import { onRefundChanged } from "../../read_models/listeners/subscriptions";
import { code, isoDay, reportsWorld, type ReportsWorld } from "../../../__tests__/test-world";

/*
 * Dashboard analytics (analytics.ts) over the same read models as the reports: who may see
 * which figures, the coach's own-teams reach, view filters inside the caller's grants, and
 * money only with `reports.finance`.
 */

let w: ReportsWorld;
beforeAll(async () => {
  w = await reportsWorld("rpta");
});

describe("analytics overview", () => {
  it("the owner sees every branch, money included", async () => {
    const o = await reports.analyticsOverview({}, { authData: w.owner });
    expect(o.scopeLabel).toBe("All branches");
    expect(o.can.finance).toBe(true);
    expect(o.kpis.activeAthletes.value).toBeGreaterThan(0);
    expect(o.kpis.attendanceRate.value).not.toBeNull();
    expect(o.kpis.collectedThisMonth).not.toBeNull();
    expect(o.revenueMonthly).toHaveLength(6);
    expect(o.attendanceWeekly.length).toBeGreaterThan(0);
    expect(o.attendanceWeekly.length).toBeLessThanOrEqual(12);
    expect(o.branches.map((b) => b.branchScopeId).sort()).toEqual(
      [w.branch1.id, w.branch2.id].sort(),
    );
    expect(o.branches.every((b) => b.collectedMinor !== null)).toBe(true);
    // the owner works leads: the funnel is there
    expect(o.funnel?.steps.length).toBeGreaterThan(0);
  });

  it("a branch filter narrows the figures; one outside the caller's reach is not found", async () => {
    const all = await reports.analyticsOverview({}, { authData: w.owner });
    const one = await reports.analyticsOverview(
      { branchScopeId: w.branch1.id },
      { authData: w.owner },
    );
    expect(one.branchScopeId).toBe(w.branch1.id);
    expect(one.branches).toEqual([]);
    expect(one.kpis.activeAthletes.value!).toBeLessThan(all.kpis.activeAthletes.value!);
    expect(
      await code(
        reports.analyticsOverview({ branchScopeId: w.branch2.id }, { authData: w.branchManager }),
      ),
    ).toBe("not_found");
  });

  it("no money without reports.finance; families and coaches can't open it", async () => {
    const bm = await reports.analyticsOverview({}, { authData: w.branchManager });
    expect(bm.can.finance).toBe(false);
    expect(bm.kpis.collectedThisMonth).toBeNull();
    expect(bm.kpis.overdue).toBeNull();
    expect(bm.revenueMonthly).toBeNull();
    expect(bm.branches.every((b) => b.collectedMinor === null && b.overdueMinor === null)).toBe(
      true,
    );
    expect(await code(reports.analyticsOverview({}, { authData: w.guardian }))).toBe(
      "permission_denied",
    );
    expect(await code(reports.analyticsOverview({}, { authData: w.coach }))).toBe(
      "permission_denied",
    );
  });
});

describe("attendance stats", () => {
  it("a coach sees their own team only, whatever they pass", async () => {
    const s = await reports.attendanceStats({}, { authData: w.coach });
    expect(s.teams.map((t) => t.teamId)).toEqual([w.u10.id]);
    expect(s.rate.value).not.toBeNull();
    expect(s.registers.due + s.registers.submitted + s.registers.confirmed).toBeGreaterThan(0);
    expect(
      await code(reports.attendanceStats({ teamId: w.marina.id }, { authData: w.coach })),
    ).toBe("not_found");
  });

  it("the owner's teams are sorted lowest rate first", async () => {
    const s = await reports.attendanceStats({}, { authData: w.owner });
    expect(s.teams).toHaveLength(3);
    const rates = s.teams.map((t) => t.rate.value ?? 2);
    expect([...rates].sort((a, b) => a - b)).toEqual(rates);
    expect(s.atRisk).toBeGreaterThan(0);
    expect(await code(reports.attendanceStats({}, { authData: w.guardian }))).toBe(
      "permission_denied",
    );
  });
});

describe("finance stats", () => {
  it("finance and owners only; ageing buckets and the 6-month series", async () => {
    const f = await reports.financeStats({}, { authData: w.finance });
    expect(f.currency).toBe("AED");
    expect(f.monthly).toHaveLength(6);
    expect(f.ageing.map((b) => b.id)).toEqual(["0_30", "31_60", "61_90", "90_plus"]);
    expect(f.collected.value).not.toBeNull();
    expect(f.refunds.count.value).not.toBeNull();
    expect(await code(reports.financeStats({}, { authData: w.branchManager }))).toBe(
      "permission_denied",
    );
  });
});

describe("enrollment stats", () => {
  it("the funnel, new leads and conversion over the CRM's leads", async () => {
    const e = await reports.enrollmentStats({}, { authData: w.owner });
    expect(e.funnel.steps.length).toBeGreaterThan(0);
    expect(e.newLeads.value).toBeGreaterThan(0);
    expect(e.bySource.length).toBeGreaterThan(0);
    expect(await code(reports.enrollmentStats({}, { authData: w.coach }))).toBe(
      "permission_denied",
    );
  });
});

/* Ported from the retired fixture adapter's analytics tests (cases the suites above don't pin). */
describe("analytics overview (fixture ports)", () => {
  it("every KPI carries its previous period; money KPIs for the owner", async () => {
    const o = await reports.analyticsOverview({}, { authData: w.owner });
    expect(o.kpis.activeAthletes.previous).not.toBeNull();
    expect(o.kpis.overdue).not.toBeNull();
  });

  it("agrees with the attendance report over the same 30 days", async () => {
    const o = await reports.analyticsOverview({}, { authData: w.owner });
    const r = await reports.attendanceAnalytics(
      { period: "custom", from: isoDay(29), to: isoDay(0), groupBy: "team" },
      { authData: w.owner },
    );
    expect(o.kpis.attendanceRate.value).toBeCloseTo(r.summary.rate ?? 0, 5);
  });

  it("one branch is labelled by name and matches its row in the all-branches view", async () => {
    const all = await reports.analyticsOverview({}, { authData: w.owner });
    const one = await reports.analyticsOverview(
      { branchScopeId: w.branch1.id },
      { authData: w.owner },
    );
    expect(one.scopeLabel).toBe("Downtown");
    expect(one.kpis.activeAthletes.value).toBe(
      all.branches.find((b) => b.branchScopeId === w.branch1.id)!.activeAthletes,
    );
  });

  it("refuses the front desk; a branch that doesn't exist is not_found", async () => {
    const desk = authAs({ tenantID: w.tenantId, grants: [grant("front_desk", w.branch1.path)] });
    expect(await code(reports.analyticsOverview({}, { authData: desk }))).toBe("permission_denied");
    expect(
      await code(
        reports.analyticsOverview({ branchScopeId: newPublicId("scope") }, { authData: w.owner }),
      ),
    ).toBe("not_found");
  });

  it("finance stats: overdue equals the sum of the ageing buckets", async () => {
    const f = await reports.financeStats({}, { authData: w.finance });
    expect(f.overdue.value).toBe(f.ageing.reduce((a, b) => a + b.amountMinor, 0));
  });
});

describe("refund metrics (refund-changed read model)", () => {
  const refund = (
    refundId: string,
    kind: RefundChangedV1["kind"],
    amountMinor: number,
    daysAgo: number,
  ): RefundChangedV1 => ({
    version: 1,
    dedupeKey: `refund-${kind}:${refundId}`,
    tenantId: w.tenantId,
    kind,
    refundId,
    orderId: null,
    invoiceId: w.invoiceIds["INV-1"]!,
    payerUserId: w.payerUserId,
    amount: { amountMinor, currency: "AED" },
    destination: "card",
    occurredAt: new Date(Date.now() - daysAgo * 86_400_000).toISOString(),
  });

  it("counts processed refunds once, by window, and drops failed ones", async () => {
    const before = await reports.financeStats({}, { authData: w.finance });
    const a = newPublicId("refund");
    const b = newPublicId("refund");
    const c = newPublicId("refund");
    await onRefundChanged(refund(a, "requested", 5_000, 3));
    await onRefundChanged(refund(a, "processed", 5_000, 2));
    await onRefundChanged(refund(a, "processed", 5_000, 2)); // redelivered
    await onRefundChanged(refund(a, "requested", 5_000, 3)); // late, out of order
    await onRefundChanged(refund(b, "processed", 2_000, 40)); // the window before
    await onRefundChanged(refund(c, "processed", 9_000, 1));
    await onRefundChanged(refund(c, "failed", 9_000, 0)); // Stripe couldn't return it

    const f = await reports.financeStats({}, { authData: w.finance });
    expect(f.refunds.count.value).toBe((before.refunds.count.value ?? 0) + 1);
    expect(f.refunds.amountMinor.value).toBe((before.refunds.amountMinor.value ?? 0) + 5_000);
    expect(f.refunds.count.previous).toBe((before.refunds.count.previous ?? 0) + 1);
    expect(f.refunds.amountMinor.previous).toBe((before.refunds.amountMinor.previous ?? 0) + 2_000);
  });

  it("is tenant-isolated: another academy's finance sees none of them", async () => {
    const other = await reportsWorld("rptb");
    const f = await reports.financeStats({}, { authData: other.finance });
    expect(f.refunds.count.value).toBe(0);
    expect(f.refunds.amountMinor.value).toBe(0);
  });
});

describe("multi-currency (row 2.48): a second-region branch billing in SAR", () => {
  it("is listed in its own currency, never added to the AED figures", async () => {
    const before = await reports.financeStats({}, { authData: w.finance });
    const invoiceId = newPublicId("invoice");
    const sar = (kind: "issued" | "paid", due: number) =>
      reports.ingestInvoice({
        version: 1,
        dedupeKey: `sar:${invoiceId}:${kind}`,
        tenantId: w.tenantId,
        kind,
        invoiceId,
        number: "INV-SAR-1",
        payerUserId: w.payerUserId,
        athleteId: w.marina.athletes[0]!,
        scopePath: w.branch2.path,
        total: { amountMinor: 50_000, currency: "SAR" },
        amountDue: { amountMinor: due, currency: "SAR" },
        dueOn: isoDay(-14),
        dayOffset: 0,
        occurredAt: new Date().toISOString(),
      });
    await sar("issued", 50_000);
    await sar("paid", 20_000); // 300.00 SAR in, 200.00 still due (not yet overdue)

    const f = await reports.financeStats({}, { authData: w.finance });
    expect(f.currency).toBe("AED");
    expect(f.invoiced.value).toBe(before.invoiced.value);
    expect(f.collected.value).toBe(before.collected.value);
    expect(f.overdue.value).toBe(before.overdue.value);
    expect(f.otherCurrencies).toEqual([
      { currency: "SAR", invoicedMinor: 50_000, collectedMinor: 30_000, overdueMinor: 0 },
    ]);

    // A view filter on the AED branch leaves the SAR branch's money out.
    const b1 = await reports.financeStats({ branchScopeId: w.branch1.id }, { authData: w.finance });
    expect(b1.otherCurrencies).toEqual([]);
  });
});

describe("multi-currency (row 2.48, decision D-2): AED + SAR branches with frozen reporting amounts", () => {
  // 500.00 SAR at 0.97933333 AED/SAR → 489.67 AED, frozen by commerce when the money moved.
  // The reports never recompute a rate: they take exactly these frozen amounts.
  const fx = { currency: "AED", rate: 0.97933333, source: "ecb", fetchedAt: isoDay(1) };

  it("adds the SAR branch's money into the AED totals at the frozen rate", async () => {
    const x = await reportsWorld("rptfx");
    const before = await reports.financeStats({}, { authData: x.finance });
    const invoiceId = newPublicId("invoice");
    const sar = (kind: "issued" | "paid", due: number, dueAed: number) =>
      reports.ingestInvoice({
        version: 1,
        dedupeKey: `sarfx:${invoiceId}:${kind}`,
        tenantId: x.tenantId,
        kind,
        invoiceId,
        number: "INV-SAR-FX",
        payerUserId: x.payerUserId,
        athleteId: x.marina.athletes[0]!,
        scopePath: x.branch2.path,
        total: { amountMinor: 50_000, currency: "SAR" },
        amountDue: { amountMinor: due, currency: "SAR" },
        dueOn: isoDay(10),
        dayOffset: 0,
        // 30_000 SAR collected: its frozen 29_380 AED comes off the frozen 48_967 AED due.
        reporting: { ...fx, totalMinor: 48_967, amountDueMinor: dueAed },
        occurredAt: new Date().toISOString(),
      });
    await sar("issued", 50_000, 48_967);
    await sar("paid", 20_000, 19_587);

    const f = await reports.financeStats({}, { authData: x.finance });
    expect(f.currency).toBe("AED");
    expect(f.invoiced.value).toBe((before.invoiced.value ?? 0) + 48_967);
    expect(f.collected.value).toBe((before.collected.value ?? 0) + 29_380);
    // Converted money is out of the other-currency list: it counts in the AED figures already.
    expect(f.otherCurrencies).toEqual(before.otherCurrencies);
    // ... and listed as billed beside its frozen AED amount, so the totals can be explained.
    expect(before.convertedCurrencies).toEqual([]);
    expect(f.convertedCurrencies).toEqual([
      {
        currency: "SAR",
        invoicedMinor: 50_000,
        invoicedReportingMinor: 48_967,
        collectedMinor: 30_000,
        collectedReportingMinor: 29_380,
      },
    ]);
  });

  it("a SAR refund frozen into AED counts in the AED refunds", async () => {
    const x = await reportsWorld("rptfy");
    const before = await reports.financeStats({}, { authData: x.finance });
    const refundId = newPublicId("refund");
    await onRefundChanged({
      version: 1,
      dedupeKey: `refund-processed:${refundId}`,
      tenantId: x.tenantId,
      kind: "processed",
      refundId,
      orderId: null,
      invoiceId: x.invoiceIds["INV-1"]!,
      payerUserId: x.payerUserId,
      amount: { amountMinor: 10_000, currency: "SAR" },
      destination: "card",
      reporting: { ...fx, amountMinor: 9_793 },
      occurredAt: new Date().toISOString(),
    });
    const f = await reports.financeStats({}, { authData: x.finance });
    expect(f.refunds.amountMinor.value).toBe((before.refunds.amountMinor.value ?? 0) + 9_793);
  });

  it("with no rate frozen the money stays apart, in its own currency", async () => {
    const x = await reportsWorld("rptfz");
    const before = await reports.financeStats({}, { authData: x.finance });
    const invoiceId = newPublicId("invoice");
    await reports.ingestInvoice({
      version: 1,
      dedupeKey: `nofx:${invoiceId}:issued`,
      tenantId: x.tenantId,
      kind: "issued",
      invoiceId,
      number: "INV-SAR-NOFX",
      payerUserId: x.payerUserId,
      athleteId: x.marina.athletes[0]!,
      scopePath: x.branch2.path,
      total: { amountMinor: 25_000, currency: "SAR" },
      amountDue: { amountMinor: 25_000, currency: "SAR" },
      dueOn: isoDay(-10), // not yet due: overdue stays out of the assertion
      dayOffset: 0,
      reporting: null, // an old row, or a currency with no rate: never recomputed
      occurredAt: new Date().toISOString(),
    });
    const f = await reports.financeStats({}, { authData: x.finance });
    expect(f.invoiced.value).toBe(before.invoiced.value);
    expect(f.otherCurrencies).toEqual([
      ...before.otherCurrencies,
      { currency: "SAR", invoicedMinor: 25_000, collectedMinor: 0, overdueMinor: 0 },
    ]);
    expect(f.convertedCurrencies).toEqual(before.convertedCurrencies);
  });
});

describe("engagement stats", () => {
  it("answers the figures with null (not zero) where nothing is countable", async () => {
    const e = await reports.engagementStats({ authData: w.owner });
    expect(new Date(e.asOf).getTime()).not.toBeNaN();
    // The reports world has no messages or announcements. Its only deliveries are the account
    // emails its staff grants send (role changed), so email is the only channel counted.
    expect(e.responseTime.value).toBeNull();
    expect(e.messageReadTime.value).toBeNull();
    expect(e.announcementReadRate.value).toBeNull();
    expect(e.waitingForReply).toBe(0);
    // Setting up the world now sends account and staff notices (notification gaps), so deliveries
    // may exist: the rate is null only with none, otherwise a 0-1 rate, never a made-up zero.
    const rate = e.notificationDelivery.overall.rate.value;
    expect(rate === null).toBe(e.notificationDelivery.channels.length === 0);
    for (const present of rate === null ? [] : [rate]) {
      expect(present).toBeGreaterThanOrEqual(0);
      expect(present).toBeLessThanOrEqual(1);
    }
    for (const m of [e.responseTime, e.messageReadTime, e.announcementReadRate])
      expect(m).toHaveProperty("previous");
  });

  it("an app ping is accepted and the active-families figure stays a 0-1 rate or null", async () => {
    await activity.appPing({ surface: "web" }, { authData: w.guardian });
    const e = await reports.engagementStats({ authData: w.owner });
    const v = e.appActiveFamilies.value;
    for (const present of v === null ? [] : [v]) {
      expect(present).toBeGreaterThanOrEqual(0);
      expect(present).toBeLessThanOrEqual(1);
    }
  });

  it("needs reports.view: families and coaches are refused", async () => {
    expect(await code(reports.engagementStats({ authData: w.guardian }))).toBe("permission_denied");
    expect(await code(reports.engagementStats({ authData: w.coach }))).toBe("permission_denied");
  });

  it("another academy's owner sees none of this academy's figures", async () => {
    const other = await reportsWorld("rptb");
    const e = await reports.engagementStats({ authData: other.owner });
    expect(e.appActiveFamilies.value).toBeNull();
  });
});
