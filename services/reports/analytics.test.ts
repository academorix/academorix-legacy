import { beforeAll, describe, expect, it } from "vitest";
import { reports } from "~encore/clients";

import { code, reportsWorld, type ReportsWorld } from "./test-world";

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
    // refunds have no read model yet: honest nulls, never zeros
    expect(f.refunds.count).toEqual({ value: null, previous: null });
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
